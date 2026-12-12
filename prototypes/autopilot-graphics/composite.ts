// Lays the rendered graphics over real footage with Autopilot's own renderer
// (renderDocFromFiles): the clips are ordinary overlay-lane clips, so they need
// no renderer change and open and move in the editor.
//   npx tsx prototypes/autopilot-graphics/composite.ts <bench out-dir> [footage.mp4]
import fs from "node:fs";
import path from "node:path";
import { probeInputStreams, renderDocFromFiles } from "@/lib/editor/render-job";
import type { ClipInput } from "@/lib/editor/filtergraph";
import { validateDoc, type OverlayClip, type TimelineDoc } from "@/lib/editor/types";

(async () => {
  const dir = path.resolve(process.argv[2] ?? "");
  const footage = path.resolve(process.argv[3] ?? "public/hero/demo/broll-main.mp4");
  const assets = new Map<string, ClipInput>();
  for (const [id, filePath] of Object.entries({ take: footage, title: path.join(dir, "title.webm"), counter: path.join(dir, "counter.webm"), hindi: path.join(dir, "hindi.webm") })) {
    const p = await probeInputStreams(filePath);
    if (id !== "take" && !p.vp9Alpha) throw new Error(`${filePath} has no alpha`);
    assets.set(id, { filePath, hasAudio: p.hasAudio, isImage: false, vp9Alpha: p.vp9Alpha });
  }
  const overlay = (assetId: string, timelineStart: number, y: number): OverlayClip => ({
    id: assetId, type: "overlay", assetId, name: "Animated graphic", timelineStart, duration: 2.5, srcIn: 0, volume: 0, muted: true, x: 0.5, y, scalePct: 1, lane: 0,
  });
  const doc: TimelineDoc = {
    version: 1, aspect: "9:16", fps: 30,
    tracks: {
      video: [{ id: "v", type: "video", assetId: "take", timelineStart: 0, duration: 9, srcIn: 0, volume: 1, muted: false }],
      overlay: [overlay("title", 0.2, 0.24), overlay("counter", 3.1, 0.3), overlay("hindi", 6, 0.24)],
      text: [], audio: [], image: [], caption: [],
    },
  };
  const err = validateDoc(doc);
  if (err) throw new Error(err);
  const tempFiles: string[] = [];
  const out = path.join(dir, "composite.mp4");
  const at = performance.now();
  await renderDocFromFiles({ doc, assets, tag: "graphics-prototype", outPath: out, tempFiles, onProgress: async () => {}, watermark: false });
  for (const f of tempFiles) fs.rmSync(f, { force: true });
  console.log(`${out} in ${((performance.now() - at) / 1000).toFixed(1)} s`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
