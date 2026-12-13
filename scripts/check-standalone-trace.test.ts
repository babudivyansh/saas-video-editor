import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findStrayFiles } from "./check-standalone-trace.mjs";

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function trace(route: string, files: string[]) {
  root ||= fs.mkdtempSync(path.join(os.tmpdir(), "trace-test-"));
  const nft = path.join(root, ".next/server", `${route}.js.nft.json`);
  fs.mkdirSync(path.dirname(nft), { recursive: true });
  // The tracer writes paths relative to the .nft.json's own folder.
  fs.writeFileSync(nft, JSON.stringify({ version: 1, files: files.map((f) => path.relative(path.dirname(nft), path.join(root, f))) }));
}

describe("findStrayFiles", () => {
  it("accepts runtime files and reports repo files with the traces that list them", () => {
    const runtime = ["node_modules/sharp/index.js", ".next/server/chunks/a.js", "public/fonts/Anton-Regular.ttf", "vendor/ffmpeg/ffmpeg", "package.json"];
    trace("app/api/ok/route", runtime);
    trace("app/api/bad/route", [...runtime, "gpu-service/main.py", "docs/a-b.md"]);
    trace("instrumentation", ["gpu-service/main.py"]);

    const strays = findStrayFiles(root, path.join(root, ".next/server"));
    expect([...strays.keys()].sort()).toEqual(["docs/a-b.md", "gpu-service/main.py"]);
    expect(strays.get("gpu-service/main.py")!.sort()).toEqual(["app/api/bad/route", "instrumentation"]);
  });
});
