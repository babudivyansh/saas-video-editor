#!/usr/bin/env node
// Standalone trace check — .next/standalone holds what the server needs, and
// nothing else from the repo.
//
// Next's output-file tracer reads path.join() and fs calls in server code. A
// path it can't fully work out becomes a wildcard matched against the project:
// `path.join(os.tmpdir(), `${jobId}-${suffix}.${ext}`)` is "*-*.*", which
// copied most of the repo (docs, tests, gpu-service, the Android app) into
// every deploy. It happened twice (PR #262 in 2026-09, again by 2026-12), and
// the second time the build printed no warning at all.
//
// The fix for a file reported here: find the temp path whose shape matches it
// and mark it, e.g. path.join(/*turbopackIgnore: true*/ os.tmpdir(), …). Never
// mark a path to a file the server ships — add that to
// outputFileTracingIncludes in next.config.ts instead, and to REQUIRED below.
//
// Run after a production build: npm run check:trace   (CI runs it)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// Folders a trace may legitimately point into. public/ and vendor/ hold the
// fonts, emoji, face-detector model, ffmpeg and yt-dlp the server reads by path.
const ALLOWED = /^(node_modules|\.next|public|vendor)\/|^package\.json$/;

/** Repo files listed by any .nft.json under serverDir that a deploy must not carry: file → the traces listing it. */
export function findStrayFiles(root, serverDir) {
  const strays = new Map();
  for (const entry of fs.readdirSync(serverDir, { recursive: true })) {
    const name = String(entry);
    if (!name.endsWith(".nft.json")) continue;
    const nft = path.join(serverDir, name);
    for (const file of JSON.parse(fs.readFileSync(nft, "utf8")).files) {
      const rel = path.relative(root, path.resolve(path.dirname(nft), file)).split(path.sep).join("/");
      if (ALLOWED.test(rel)) continue;
      const trace = name.split(path.sep).join("/").replace(/\.js\.nft\.json$/, "");
      strays.set(rel, [...(strays.get(rel) ?? []), trace]);
    }
  }
  return strays;
}

/** Files the server opens by path at runtime, which a too-eager ignore would drop. */
export function requiredFiles(platform, arch) {
  return [
    "server.js",
    "vendor/models/yunet/face_detection_yunet_2023mar.onnx",
    "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
    "node_modules/pdfkit/js/data/Helvetica.afm",
    "public/fonts/Poppins-Bold.ttf",
    "public/emoji/LICENSE.md",
    // sharp's native code: libvips ships beside the binding on Windows and in
    // its own package everywhere else.
    platform === "win32" ? `node_modules/@img/sharp-win32-${arch}/lib` : `node_modules/@img/sharp-libvips-${platform}-${arch}/lib`,
    platform === "win32" ? "node_modules/ffmpeg-static/ffmpeg.exe" : "node_modules/ffmpeg-static/ffmpeg",
    ...(platform === "linux" ? ["vendor/ffmpeg/ffmpeg", "vendor/yt-dlp/yt-dlp_linux"] : []),
  ];
}

function main() {
  const serverDir = path.join(ROOT, ".next", "server");
  const standalone = path.join(ROOT, ".next", "standalone");
  if (!fs.existsSync(serverDir) || !fs.existsSync(standalone)) {
    console.error("✗ no production build found — run `npm run build:no-db` first.");
    process.exit(1);
  }

  const strays = findStrayFiles(ROOT, serverDir);
  const missing = requiredFiles(process.platform, process.arch).filter((f) => !fs.existsSync(path.join(standalone, f)));

  if (strays.size) {
    console.error(`✗ ${strays.size} repo file(s) are traced into .next/standalone but are not runtime files:`);
    for (const [file, traces] of [...strays].slice(0, 20)) {
      console.error(`    ${file}  (${traces.length} trace${traces.length === 1 ? "" : "s"}, e.g. ${traces[0]})`);
    }
    if (strays.size > 20) console.error(`    … and ${strays.size - 20} more`);
    console.error("  A path in server code is being read as a wildcard. See the header of scripts/check-standalone-trace.mjs.");
  }
  if (missing.length) {
    console.error("✗ runtime files missing from .next/standalone:");
    for (const f of missing) console.error(`    ${f}`);
  }
  if (strays.size || missing.length) process.exit(1);
  console.log("✓ standalone trace: runtime files present, no repo files copied in");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
