// Hindi text clips: drawn by libass (drawtext can't shape Devanagari), placed
// where drawtext would put them. English clips must not change at all.

import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildFilterGraph, writeTextFiles } from "./filtergraph";
import { buildTextAss, escapeAssLiteral, needsShaping } from "./text-ass";
import { titleLineGap } from "@/lib/auto-edit/assemble";
import type { TextClip, TimelineDoc } from "./types";
import { ffmpegBin } from "@/utils/ffmpeg-render";

const HINDI = "पुणे में नदी पर नया पुल खुला";
const FRAME = { w: 1080, h: 1920, scale: 1 };

function clip(o: Partial<TextClip> = {}): TextClip {
  return {
    type: "text", id: "t1", timelineStart: 0, duration: 2, text: HINDI, fontFamily: "Poppins", fontSizePct: 0.035,
    color: "#ffffff", bold: false, align: "center", x: 0.5, y: 0.5, bgColor: null, ...o,
  };
}

function doc(text: TextClip[]): TimelineDoc {
  return {
    version: 1, aspect: "9:16", fps: 30,
    tracks: {
      video: [{ id: "v", type: "video", assetId: "a", timelineStart: 0, duration: 4, srcIn: 0, volume: 1, muted: false }],
      text, audio: [], image: [], caption: [], overlay: [],
    },
  };
}

const ass = (c: TextClip, frame = FRAME) => buildTextAss([{ clip: c, text: c.text }], frame);
const events = (s: string) => s.split("\n").filter((l) => l.startsWith("Dialogue:"));
const pos = (line: string) => line.match(/\\pos\(([-\d.]+),([-\d.]+)\)/)!.slice(1).map(Number);

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "text-ass-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

function graph(d: TimelineDoc, scale = 1) {
  const textFiles = writeTextFiles(d, dir, "job", scale);
  const { filterComplex } = buildFilterGraph({
    doc: d, assets: new Map([["a", { filePath: "/tmp/a.mp4", hasAudio: false }]]), textFiles, scale, outputPath: "/tmp/o.mp4",
  });
  return { textFiles, filterComplex };
}
/** Order the text filters are painted in. */
const painted = (fc: string) => [...fc.matchAll(/\b(drawtext|ass)=(?:textfile|filename)='[^']*job-text-(\d+)/g)].map((m) => `${m[1]}${m[2]}`);

describe("which text goes to libass", () => {
  it("is only text with Devanagari in it", () => {
    expect(needsShaping(HINDI)).toBe(true);
    expect(needsShaping("Pune में")).toBe(true);
    expect(needsShaping("Ek naya pul, 50% off! ₹99 — café")).toBe(false);
  });

  it("keeps English on drawtext and burns Hindi with complex shaping", () => {
    const { filterComplex } = graph(doc([clip({ id: "en", text: "New bridge" }), clip({ id: "hi" })]));
    expect(painted(filterComplex)).toEqual(["drawtext0", "ass1"]);
    expect(filterComplex).toMatch(/ass=filename='[^']*job-text-1\.ass':fontsdir='[^']*public\/fonts':shaping=complex/);
  });
});

describe("sharing one ass filter", () => {
  const hi = (id: string, o: Partial<TextClip> = {}) => clip({ id, ...o });
  const en = (id: string, o: Partial<TextClip> = {}) => clip({ id, text: "English", ...o });

  it("draws consecutive Hindi clips together", () => {
    const { filterComplex, textFiles } = graph(doc([hi("a"), hi("b"), hi("c")]));
    expect(painted(filterComplex)).toEqual(["ass0"]);
    expect(events(fs.readFileSync(textFiles.get("a")!, "utf8"))).toHaveLength(3);
  });

  it("keeps the paint order when an English clip sits between two on screen", () => {
    expect(painted(graph(doc([hi("a"), en("b"), hi("c")])).filterComplex)).toEqual(["ass0", "drawtext1", "ass2"]);
  });

  it("still shares past an English clip that is never on screen with the later one", () => {
    const d = doc([hi("a", { duration: 0.5 }), en("b", { timelineStart: 1, duration: 0.5 }), hi("c", { timelineStart: 2 })]);
    expect(painted(graph(d).filterComplex)).toEqual(["ass0", "drawtext1"]);
  });

  it("keeps text behind the overlays apart from text above them", () => {
    expect(painted(graph(doc([hi("a"), hi("b", { behind: true })])).filterComplex)).toEqual(["ass1", "ass0"]);
  });

  it("leaves hidden clips out", () => {
    expect(painted(graph(doc([hi("a", { hidden: true })])).filterComplex)).toEqual([]);
  });
});

describe("untrusted text and colours", () => {
  it("can't open an override block or use an ASS escape", () => {
    const body = escapeAssLiteral("हा{\\p1}m 0 0\\N{\\fs900}\u0000\nDialogue: x");
    expect(body).not.toMatch(/(?<!\\)[{}]/);
    expect(body).not.toMatch(/\\[a-zA-Z]/);
    expect(body).not.toMatch(/[\u0000-\u001f]/);
  });

  it("never lets a clip add a line to the file", () => {
    expect(events(ass(clip({ text: "हा\nDialogue: 0,0:00:00.00,0:00:09.00,Default,,0,0,0,,x" })))).toHaveLength(2);
    expect(events(ass(clip({ text: "हा\u2028Dialogue: x\u0085" })))).toHaveLength(1);
  });

  it("rejects a colour that isn't #rrggbb", () => {
    expect(() => ass(clip({ color: "#fff}{\\p1" }))).toThrow("invalid colour");
  });
});

describe("placement", () => {
  it("anchors by alignment, and the frame scale moves everything with it", () => {
    const [c] = pos(events(ass(clip()))[0]!);
    const [l] = pos(events(ass(clip({ align: "left", x: 0.1 })))[0]!);
    const [r] = pos(events(ass(clip({ align: "right", x: 0.9 })))[0]!);
    expect(l).toBe(108);
    const width = 972 - r!;
    expect(width).toBeGreaterThan(700);
    expect(c).toBeCloseTo(540 - width / 2, 1);
    const [x4k] = pos(events(ass(clip(), { w: 2160, h: 3840, scale: 2 }))[0]!);
    expect(x4k! / 2).toBeCloseTo(c!, 0);
  });

  it("uses a Devanagari font for the Hindi part only, when the clip's font has none", () => {
    const line = events(ass(clip({ fontFamily: "Anton", text: "Pune में 2027" })))[0]!;
    expect([...line.matchAll(/\\fn([^\\]+)/g)].map((m) => m[1])).toEqual(["Anton Regular", "Mukta ExtraBold", "Anton Regular"]);
    expect(events(ass(clip()))[0]).toContain("\\fnPoppins Bold");
  });

  it("paints box, shadow, then text, twice for faux bold", () => {
    const shadow = { color: "#112233", offsetXPct: 0.01, offsetYPct: 0.01, opacity: 0.5 };
    const lines = events(ass(clip({ bgColor: "#dc2626", shadow })));
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("\\p1");
    expect(lines[1]).toContain("\\1c&H332211&");
    expect(lines[2]).toContain("\\1c&HFFFFFF&");
    expect(events(ass(clip({ bold: true })))).toHaveLength(2);
    expect(events(ass(clip({ bold: true, strokeColor: "#000000" })))).toHaveLength(1);
  });
});

describe("wrapped Autopilot titles", () => {
  it("leaves room between lines for Hindi vowel signs, and English as it was", () => {
    expect(titleLineGap(HINDI)).toBeGreaterThan(1.4);
    expect(titleLineGap(HINDI, true)).toBeGreaterThan(titleLineGap(HINDI));
    expect(titleLineGap("New bridge opens", true)).toBe(1.18);
    expect(titleLineGap("New bridge opens")).toBe(1.18);
  });
});

describe("timing", () => {
  it("covers the same frames drawtext's inclusive window does", () => {
    // Frames 2 to 62 at 30 fps: 66.7 ms to 2066.7 ms.
    const line = events(ass(clip({ timelineStart: 2 / 30, duration: 2 })))[0]!;
    expect(line).toContain("0:00:00.06,0:00:02.07");
  });

  it("splits at keyframes with no gap or overlap, and animates between them", () => {
    const keyframes = [
      { t: 0, x: 0.3, y: 0.2, scale: 0.5, opacity: 0 },
      { t: 0.5, x: 0.5, y: 0.3, scale: 1, opacity: 1 },
    ];
    const lines = events(ass(clip({ timelineStart: 1, keyframes })));
    expect(lines.map((l) => l.split(",").slice(1, 3))).toEqual([["0:00:01.00", "0:00:01.50"], ["0:00:01.50", "0:00:03.01"]]);
    expect(lines[0]).toMatch(/\\move\([^)]*,0,500\).*\\fscx50\\fscy50\\alpha&HFF&\\t\(0,500,\\fscx100\\fscy100\\alpha&H00&\)/);
    expect(lines[1]).toContain("\\pos(");
    expect(lines[1]).not.toContain("\\t(");
  });
});

describe("rendered by ffmpeg", () => {
  /** Ink bounds of white text on black, via a raw grey frame. */
  function inkBounds(textClip: TextClip) {
    const d = doc([textClip]);
    const file = [...writeTextFiles(d, dir, "job", 0.25).values()][0]!.replace(/\\/g, "/").replace(/:/g, "\\:");
    const fonts = path.join(process.cwd(), "public/fonts").replace(/\\/g, "/").replace(/:/g, "\\:");
    const r = spawnSync(ffmpegBin, [
      "-v", "error", "-f", "lavfi", "-i", "color=black:s=270x480:r=10:d=0.1",
      "-vf", `ass=filename='${file}':fontsdir='${fonts}':shaping=complex,format=gray`,
      "-frames:v", "1", "-f", "rawvideo", "-",
    ], { maxBuffer: 1 << 24 });
    expect(r.status, r.stderr.toString()).toBe(0); // not "stderr is empty": fontconfig warns there on Linux
    const b = { left: 270, right: -1, top: 480, bottom: -1 };
    r.stdout.forEach((v, i) => {
      if (v < 100) return;
      const [x, y] = [i % 270, Math.floor(i / 270)];
      b.left = Math.min(b.left, x); b.right = Math.max(b.right, x);
      b.top = Math.min(b.top, y); b.bottom = Math.max(b.bottom, y);
    });
    return b;
  }

  it("centres the line box on the clip's position, as the preview does", () => {
    // Ink centres Chrome draws for the preview's CSS, in px below y on a 1920 px frame.
    for (const [fontFamily, below] of [["Poppins", 0], ["Anton", 6]] as const) {
      const b = inkBounds(clip({ fontFamily, y: 0.25 }));
      expect(Math.abs((b.left + b.right) / 2 - 135)).toBeLessThan(2);
      expect(Math.abs((b.top + b.bottom) / 2 - 120 - below / 4)).toBeLessThan(2);
    }
  }, 30_000);
});
