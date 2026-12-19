import { describe, expect, it } from "vitest";
import { brollInDoc, dubInDoc, reframeInDoc, swapAssetInDoc } from "./ai-result-doc";
import { readCopilotActions } from "./copilot";
import { MAX_OVERLAY_LANES, validateDoc, type TimelineDoc } from "./types";

const doc = (): TimelineDoc => ({
  version: 1, aspect: "9:16", fps: 30,
  tracks: { video: [{ type: "video", id: "v1", assetId: "a", srcIn: 4, timelineStart: 0, duration: 5, volume: 1, muted: false }], text: [], audio: [], image: [], caption: [], overlay: [] },
});
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

describe("an AI result on the timeline, as the editor places it", () => {
  it("swaps the clip onto the new file, which starts where the clip did", () => {
    const d = swapAssetInDoc(doc(), "v1", "b", 4);
    expect(d.tracks.video[0]).toMatchObject({ assetId: "b", srcIn: 0 });
    expect(validateDoc(d)).toBeNull();
  });

  it("writes the camera path, and clears a fixed focus", () => {
    const d = reframeInDoc({ ...doc(), tracks: { ...doc().tracks, video: [{ ...doc().tracks.video[0]!, focusX: 0.2, fit: "fit" }] } }, "v1", [{ t: 0, x: 0.4, y: 0.5 }]);
    expect(d.tracks.video[0]).toMatchObject({ focusKeyframes: [{ t: 0, x: 0.4, y: 0.5 }], focusX: undefined, fit: undefined });
    expect(() => reframeInDoc(doc(), "v1", [])).toThrow(/No camera path/);
  });

  it("puts a dub under the clip and mutes the clip", () => {
    const d = dubInDoc(doc(), "v1", "voice", "Hindi", id);
    expect(d.tracks.video[0]!.muted).toBe(true);
    expect(d.tracks.audio).toMatchObject([{ assetId: "voice", timelineStart: 0, duration: 5, srcIn: 0, name: "Dub · Hindi" }]);
    expect(validateDoc(d)).toBeNull();
  });

  it("lays B-roll on the lowest free lane, and says so when every lane is busy", () => {
    let d = doc();
    for (let i = 0; i < MAX_OVERLAY_LANES; i++) d = brollInDoc(d, "b", 1, 2, id);
    expect(d.tracks.overlay.map((o) => o.lane)).toEqual([0, 1, 2, 3].slice(0, MAX_OVERLAY_LANES));
    expect(brollInDoc(d, "b", 4, 1, id).tracks.overlay.at(-1)!.lane).toBe(0);
    expect(() => brollInDoc(d, "b", 2, 1, id)).toThrow(/overlay lane is busy/);
    expect(validateDoc(d)).toBeNull();
  });

  it("says the clip went, if it was taken off the timeline meanwhile", () => {
    expect(() => swapAssetInDoc(doc(), "gone", "b")).toThrow(/in your Assets/);
    expect(() => dubInDoc(doc(), "gone", "b", "", id)).toThrow(/in your Assets/);
  });
});

describe("copilot changes from arguments", () => {
  it("keeps the known ones, clamped, and drops the rest", () => {
    expect(readCopilotActions([{ action: "fadeInOut", seconds: 9 }, { action: "setFps", fps: 7 }, { action: "rm -rf" }, "x"])).toEqual([{ action: "fadeInOut", seconds: 3 }]);
    expect(readCopilotActions("not a list")).toEqual([]);
    expect(readCopilotActions(Array.from({ length: 20 }, () => ({ action: "setNormalizeAudio", on: true })))).toHaveLength(8);
  });
});
