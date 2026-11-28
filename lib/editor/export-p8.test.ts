// Editor Phase 8: range export, file size, caption files, templates.

import { describe, expect, it } from "vitest";
import { buildFilterGraph, exportRangeOf } from "./filtergraph";
import { captionsToText, captionsToVtt } from "./srt";
import { PROJECT_TEMPLATES, templateDoc } from "./templates";
import { validateDoc, type CaptionClip, type TimelineDoc } from "./types";

const doc = (over: Partial<TimelineDoc> = {}): TimelineDoc => ({
  version: 1, aspect: "9:16", fps: 30, ...over,
  tracks: { video: [{ type: "video", id: "v", assetId: "a", timelineStart: 0, duration: 10, srcIn: 0, volume: 1, muted: false }], text: [], audio: [], image: [], caption: [], overlay: [] },
});
const build = (d: TimelineDoc) => buildFilterGraph({ doc: d, assets: new Map([["a", { filePath: "/tmp/a.mp4", hasAudio: true }]]), textFiles: new Map(), outputPath: "/tmp/o.mp4" });

describe("range export", () => {
  it("cuts the finished picture and mix to the range and shortens -t", () => {
    const { args, durationSec } = build(doc({ range: { start: 2, end: 5 }, exportRange: true }));
    const g = args[args.indexOf("-filter_complex") + 1]!;
    expect(g).toContain("trim=start=2:end=5,setpts=PTS-STARTPTS[vrange]");
    expect(g).toContain("atrim=start=2:end=5,asetpts=PTS-STARTPTS[arange]");
    expect(args[args.indexOf("-t") + 1]).toBe("3");
    expect(durationSec).toBe(3);
  });

  it("ignores the range unless asked, and clamps it to the timeline", () => {
    expect(build(doc({ range: { start: 2, end: 5 } })).durationSec).toBe(10);
    expect(exportRangeOf({ start: 8, end: 30 }, 10)).toEqual({ start: 8, end: 10 });
    expect(exportRangeOf({ start: 12, end: 30 }, 10)).toBeNull();
  });

  it("maps file size to x264 quality", () => {
    const crf = (d: TimelineDoc) => { const { args } = build(d); return args[args.indexOf("-crf") + 1]; };
    expect(crf(doc())).toBe("23");
    expect(crf(doc({ exportSize: "small" }))).toBe("28");
    expect(crf(doc({ exportSize: "best" }))).toBe("19");
    expect(validateDoc(doc({ exportSize: "huge" as "best" }))).toMatch(/exportSize/);
  });
});

describe("caption files", () => {
  const cue = (text: string, start: number): CaptionClip => ({
    type: "caption", id: text, timelineStart: start, duration: 1.5, text, highlightMode: "none",
    fontFamily: "Arial", fontSizePct: 0.04, color: "#ffffff", bold: true, x: 0.5, y: 0.8, bgColor: null,
  } as CaptionClip);

  it("writes WebVTT and a plain transcript", () => {
    const cues = [cue("second", 3), cue("first", 0.25)];
    expect(captionsToVtt(cues)).toBe("WEBVTT\n\n1\n00:00:00.250 --> 00:00:01.750\nfirst\n\n2\n00:00:03.000 --> 00:00:04.500\nsecond\n");
    expect(captionsToText(cues)).toBe("first\nsecond");
  });
});

describe("project templates", () => {
  it("every template builds a valid document", () => {
    let n = 0;
    for (const t of PROJECT_TEMPLATES) {
      const d = templateDoc(t, () => `id${n++}`);
      expect(validateDoc(d), t.id).toBeNull();
      expect(d.aspect).toBe(t.aspect);
      expect(d.tracks.text.length).toBe(t.texts.length);
    }
  });
});
