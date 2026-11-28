// Editor Phase 2 store actions: freeze frame, attributes, replace media,
// group drag, slip, in/out range.

import { beforeEach, describe, expect, it } from "vitest";
import { FREEZE_FRAME_SEC, useEditorStore } from "./editorStore";
import { DEFAULT_DOC, type AudioClip, type TimelineDoc, type VideoClip } from "@/lib/editor/types";

const v = (id: string, timelineStart: number, duration: number, extra: Partial<VideoClip> = {}): VideoClip => ({
  type: "video", id, assetId: "a1", timelineStart, duration, srcIn: 0, volume: 1, muted: false, ...extra,
});
const a = (id: string, timelineStart: number, duration: number): AudioClip => ({
  type: "audio", id, assetId: "s1", timelineStart, duration, srcIn: 0, volume: 1,
});
function load(video: VideoClip[], audio: AudioClip[] = []) {
  const doc: TimelineDoc = { ...structuredClone(DEFAULT_DOC), tracks: { ...DEFAULT_DOC.tracks, video, audio } };
  useEditorStore.getState().loadProject("p1", doc, 1);
}
const st = () => useEditorStore.getState();

describe("freeze frame", () => {
  beforeEach(() => load([v("a", 0, 6, { srcIn: 10 }), v("b", 6, 4)]));

  it("splits at the playhead, inserts a held frame and pushes later clips right", () => {
    st().setCurrentTime(2);
    st().freezeAtPlayhead();
    const vids = st().doc.tracks.video;
    expect(vids.map((c) => [c.timelineStart, c.duration, !!c.freeze])).toEqual([
      [0, 2, false],
      [2, FREEZE_FRAME_SEC, true],
      [2 + FREEZE_FRAME_SEC, 4, false],
      [6 + FREEZE_FRAME_SEC, 4, false],
    ]);
    expect(vids[1].srcIn).toBe(12);
  });
});

describe("copy / paste attributes", () => {
  it("copies the look of one clip onto the selected others, not their timing", () => {
    load([v("a", 0, 2, { filter: "warm", scale: 0.5 }), v("b", 2, 3), v("c", 5, 3)]);
    st().select({ track: "video", clipId: "a" });
    st().copyAttributes();
    st().select({ track: "video", clipId: "b" });
    st().toggleSelect({ track: "video", clipId: "c" });
    st().pasteAttributes();
    const [, b, c] = st().doc.tracks.video;
    expect([b.filter, b.scale, b.timelineStart, b.duration]).toEqual(["warm", 0.5, 2, 3]);
    expect(c.filter).toBe("warm");
  });
});

describe("replace media", () => {
  it("swaps the source, resets trim-in and clamps to the new length", () => {
    load([v("a", 0, 8, { srcIn: 4 })]);
    st().setReplaceTarget({ track: "video", clipId: "a" });
    st().replaceClipAsset("a2", 5);
    expect(st().doc.tracks.video[0]).toMatchObject({ assetId: "a2", srcIn: 0, duration: 5, timelineStart: 0 });
    expect(st().replaceTarget).toBeNull();
  });
});

describe("group drag and slip", () => {
  it("moves every grouped clip together, stopping the group at 0", () => {
    load([v("a", 2, 2)], [a("m", 3, 2)]);
    st().select({ track: "video", clipId: "a" });
    st().toggleSelect({ track: "audio", clipId: "m" });
    st().groupSelected();
    const before = structuredClone(st().doc);
    const gid = before.tracks.video[0].groupId!;
    st().moveGroupTransient(gid, -5, before);
    expect([st().doc.tracks.video[0].timelineStart, st().doc.tracks.audio[0].timelineStart]).toEqual([0, 1]);
  });

  it("slip changes srcIn only", () => {
    load([v("a", 1, 2, { srcIn: 3 })]);
    st().slipClipTransient("video", "a", 5);
    expect(st().doc.tracks.video[0]).toMatchObject({ timelineStart: 1, duration: 2, srcIn: 5 });
  });
});

describe("in / out range", () => {
  beforeEach(() => load([v("a", 0, 10)]));

  it("I then O marks a range; Alt+X clears it", () => {
    st().setCurrentTime(2);
    st().markRange("in");
    st().setCurrentTime(6);
    st().markRange("out");
    expect(st().doc.range).toEqual({ start: 2, end: 6 });
    st().clearRange();
    expect(st().doc.range).toBeUndefined();
  });

  it("an out before the in starts the range from 0", () => {
    st().setCurrentTime(6);
    st().markRange("in");
    st().setCurrentTime(3);
    st().markRange("out");
    expect(st().doc.range).toEqual({ start: 0, end: 3 });
  });
});
