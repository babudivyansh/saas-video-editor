// Editor Phase 4: keyframes for image and overlay clips.

import { describe, expect, it } from "vitest";
import { hasPlaceKeyframeAt, placeAnimates, placeExpr, placementPatch, placeStateAt, removePlaceKeyframe, setPlaceKeyframe } from "./doc-utils";
import type { ImageClip, TimelineDoc } from "./types";
import { validateDoc } from "./types";

const img = (over: Partial<ImageClip> = {}): ImageClip => ({
  type: "image", id: "i", assetId: "a", timelineStart: 2, duration: 4, x: 0.5, y: 0.5, scalePct: 0.4, opacity: 1, ...over,
});
const two = img({
  keyframes: [
    { t: 0, x: 0.2, y: 0.2, scale: 1, opacity: 0, rotation: 0 },
    { t: 2, x: 0.8, y: 0.6, scale: 2, opacity: 1, rotation: 90 },
  ],
});

describe("placeStateAt", () => {
  it("is the static placement with no keyframes", () => {
    expect(placeStateAt(img({ rotationDeg: 10 }), 1)).toEqual({ x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 10 });
  });

  it("interpolates between keyframes and holds outside them", () => {
    expect(placeStateAt(two, 1)).toEqual({ x: 0.5, y: 0.4, scale: 1.5, opacity: 0.5, rotation: 45 });
    expect(placeStateAt(two, 3).x).toBe(0.8);
  });
});

describe("editing", () => {
  it("adds, finds and removes a keyframe", () => {
    const kfs = setPlaceKeyframe(img(), 1, { x: 0.9 });
    expect(kfs).toEqual([{ t: 1, x: 0.9, y: 0.5, scale: 1, opacity: 1, rotation: 0 }]);
    const c = img({ keyframes: kfs });
    expect(hasPlaceKeyframeAt(c, 1.01)).toBe(true);
    expect(removePlaceKeyframe(c, 1)).toBeUndefined();
  });

  it("writes to the keyframe at the playhead once animated, else to the clip", () => {
    expect(placementPatch(img(), 1, { x: 0.3, scale: 2, rotation: 0 })).toEqual({ x: 0.3, scalePct: 0.8, rotationDeg: undefined });
    const patch = placementPatch(two, 2, { x: 0.1 });
    expect(patch.keyframes?.[1]?.x).toBe(0.1);
  });
});

describe("placeExpr", () => {
  it("builds the same curve as an ffmpeg expression from the given clock origin", () => {
    expect(placeExpr(two, "x", 2, (n) => n)).toBe("if(lt(t,2),0.2,if(lt(t,4),0.2+(0.6000000000000001)*(t-2)/2,0.8))");
    expect(placeAnimates(two, "y")).toBe(true);
    expect(placeAnimates(img(), "x")).toBe(false);
  });
});

describe("validation", () => {
  const doc = (image: ImageClip[]): TimelineDoc => ({
    version: 1, aspect: "9:16", fps: 30, tracks: { video: [], text: [], audio: [], image, caption: [], overlay: [] },
  });
  it("accepts keyframes and rejects bad ones", () => {
    expect(validateDoc(doc([two]))).toBeNull();
    expect(validateDoc(doc([img({ keyframes: [{ t: 9, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0 }] })]))).toMatch(/keyframe/);
    expect(validateDoc(doc([img({ keyframes: [{ t: 1, x: 0.5, y: 0.5, scale: 9, opacity: 1, rotation: 0 }] })]))).toMatch(/keyframe/);
  });
});
