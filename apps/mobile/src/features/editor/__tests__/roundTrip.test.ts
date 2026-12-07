import { editorSaveRequest, normalizeDoc, validateDoc, type AnyClip, type TimelineDoc, type VideoClip } from "@clipiro/shared";
import { addText, duplicate, insertMedia, moveVideo, remove, setClipVolume, setLook, setOriginalVolume, setTexts, split, styleCaptions, trimVideo, updateClip } from "../docOps";

// EDIT-001 / EDIT-008: a project made on the web opens on the phone, is
// edited, and saves back without losing anything only the web editor uses
// (keyframes, colour grades, picture-in-picture, track switches, markers…).
// Every phone edit runs on three web-shaped documents; each must still pass
// the renderer's validateDoc, and every clip the edit didn't touch must come
// back exactly as it was (video clips may only move along the track).

const FUTURE = { addedByALaterWebRelease: { nested: [1, 2, 3] } };

const reframed = (id: string, start: number, duration: number, srcIn: number): VideoClip => ({
  id,
  type: "video",
  assetId: "a_src",
  timelineStart: start,
  duration,
  srcIn,
  volume: 0.8,
  muted: false,
  focusX: 0.4,
  focusY: 0.5,
  focusKeyframes: [
    { t: 0, x: 0.3, y: 0.5 },
    { t: duration / 2, x: 0.6, y: 0.45 },
    { t: duration, x: 0.5, y: 0.5 },
  ],
});

/** An AutoClip clip opened in the editor: Smart reframe path, word-timed captions, markers. */
function autoclipEdit(): TimelineDoc {
  return {
    version: 1,
    aspect: "9:16",
    fps: 30,
    magnet: true,
    markers: [{ id: "mk1", t: 3.5, label: "Hook", color: "#20d68a" }],
    tracks: {
      video: [reframed("v1", 0, 8, 12), reframed("v2", 8, 6, 40)],
      text: [],
      audio: [],
      image: [],
      overlay: [],
      caption: [
        {
          id: "c1",
          type: "caption",
          timelineStart: 0,
          duration: 2,
          text: "nobody tells you",
          words: [
            { word: "nobody", startMs: 0, endMs: 600 },
            { word: "tells", startMs: 600, endMs: 1200 },
            { word: "you", startMs: 1200, endMs: 2000 },
          ],
          fontFamily: "Poppins",
          fontSizePct: 0.05,
          color: "#ffffff",
          bold: true,
          bgColor: null,
          x: 0.5,
          y: 0.8,
          highlightMode: "word",
          highlightColor: "#c8ff55",
          templateId: "clean",
        },
      ],
    },
  };
}

/** A graded multi-clip edit: colour, transitions, PiP with motion, a sticker with keyframes, track switches. */
function gradedEdit(): TimelineDoc {
  const v1: VideoClip = {
    id: "v1",
    type: "video",
    assetId: "a1",
    timelineStart: 0,
    duration: 6,
    srcIn: 0,
    volume: 1,
    muted: false,
    speed: 1.5,
    fadeIn: 0.5,
    filter: "cinematic",
    effect: "zoomPulse",
    effectStrength: 0.6,
    transitionOut: "fade",
    transitionDurationSec: 0.5,
    adjust: { brightness: 0.05, contrast: 1.1, saturation: 1.05, warmth: 0.1, sharpen: 0.2, vignette: 0.3, grade: { shadows: { hue: 200, amount: 0.2 }, highlights: { hue: 40, amount: 0.15 } } },
    scale: 1.1,
    offsetX: 0.02,
    rotationDeg: 2,
    flipH: true,
    name: "Intro",
    ...FUTURE,
  } as VideoClip;
  return {
    version: 1,
    aspect: "16:9",
    fps: 30,
    normalizeAudio: true,
    cleanVoice: { denoise: "strong", declip: true },
    range: { start: 1, end: 9 },
    exportRange: true,
    trackState: { audio: { muted: true }, image: { locked: true } },
    ...FUTURE,
    tracks: {
      video: [v1, { id: "v2", type: "video", assetId: "a2", timelineStart: 6, duration: 4, srcIn: 2, volume: 1, muted: false, reverse: true, fit: "fit" }],
      text: [],
      audio: [{ id: "au1", type: "audio", assetId: "m1", timelineStart: 0, duration: 10, srcIn: 0, volume: 0.3, fadeOut: 1, duck: true, duckLevel: 0.2 }],
      image: [
        {
          id: "im1",
          type: "image",
          assetId: "logo",
          timelineStart: 1,
          duration: 4,
          x: 0.85,
          y: 0.15,
          scalePct: 0.2,
          opacity: 0.9,
          keyframes: [
            { t: 0, x: 0.85, y: 0.15, scale: 1, opacity: 0, rotation: 0 },
            { t: 1, x: 0.85, y: 0.15, scale: 1, opacity: 1, rotation: 10 },
          ],
        },
      ],
      overlay: [
        {
          id: "ov1",
          type: "overlay",
          assetId: "cam",
          timelineStart: 2,
          duration: 5,
          srcIn: 0,
          volume: 0,
          muted: true,
          x: 0.8,
          y: 0.8,
          scalePct: 0.3,
          lane: 0,
          crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
          adjust: { brightness: 0, contrast: 1, saturation: 1.2, warmth: 0 },
          keyframes: [
            { t: 0, x: 0.8, y: 0.8, scale: 1, opacity: 1, rotation: 0 },
            { t: 4, x: 0.2, y: 0.8, scale: 1.2, opacity: 1, rotation: 0 },
          ],
        },
      ],
      caption: [],
    },
  };
}

/** A title-card edit: animated, rich, grouped text; locked and hidden clips. */
function titleEdit(): TimelineDoc {
  return {
    version: 1,
    aspect: "1:1",
    fps: 30,
    background: "#000000",
    tracks: {
      video: [{ id: "v1", type: "video", assetId: "a1", timelineStart: 0, duration: 10, srcIn: 0, volume: 1, muted: false, locked: true }],
      text: [
        {
          id: "t1",
          type: "text",
          timelineStart: 0,
          duration: 4,
          text: "Five lessons",
          fontFamily: "Poppins",
          fontSizePct: 0.08,
          color: "#ffffff",
          bold: true,
          align: "center",
          x: 0.5,
          y: 0.3,
          bgColor: null,
          groupId: "g1",
          shadow: { color: "#000000", offsetXPct: 0.01, offsetYPct: 0.01, opacity: 0.6, blurPx: 4 },
          gradient: { from: "#20d68a", to: "#c8ff55", angleDeg: 90 },
          entrance: { type: "fade", duration: 0.4, delay: 0 },
          keyframes: [
            { t: 0, x: 0.5, y: 0.35, scale: 0.9, opacity: 0 },
            { t: 1, x: 0.5, y: 0.3, scale: 1, opacity: 1 },
          ],
        },
        { id: "t2", type: "text", timelineStart: 4, duration: 3, text: "from a year of shorts", fontFamily: "Poppins", fontSizePct: 0.05, color: "#ffffff", bold: false, align: "center", x: 0.5, y: 0.4, bgColor: null, groupId: "g1", hidden: true },
      ],
      audio: [],
      image: [],
      overlay: [],
      caption: [],
    },
  } as TimelineDoc;
}

const WEB_DOCS = { "AutoClip edit": autoclipEdit, "graded edit": gradedEdit, "title edit": titleEdit };

const byId = (d: TimelineDoc) => {
  const m = new Map<string, AnyClip>();
  for (const track of Object.values(d.tracks)) for (const c of track as AnyClip[]) m.set(c.id, c);
  return m;
};

/** Doc-level fields and every untouched clip survive (video clips may only move). */
function expectPreserved(before: TimelineDoc, after: TimelineDoc, touched: string[]) {
  expect(validateDoc(after)).toBeNull();
  const { tracks: _b, ...beforeTop } = before;
  const { tracks: _a, ...afterTop } = after;
  expect(afterTop).toEqual(beforeTop);
  const next = byId(after);
  for (const [id, clip] of byId(before)) {
    if (touched.includes(id) || !next.has(id)) continue;
    const { timelineStart: _s1, ...was } = clip;
    const { timelineStart: _s2, ...now } = next.get(id)!;
    expect({ ...now, at: id }).toEqual({ ...was, at: id });
  }
}

describe.each(Object.entries(WEB_DOCS))("phone edits on a web %s", (_name, make) => {
  it("is a valid doc that the save request passes through unchanged", () => {
    const d = make();
    expect(validateDoc(d)).toBeNull();
    expect(normalizeDoc(d)).toEqual(d);
    expect(editorSaveRequest.parse({ doc: d, expectedVersion: 3 }).doc).toEqual(d);
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });

  it("split, duplicate, move and delete keep everything else", () => {
    const d = make();
    const mid = d.tracks.video[0]!.duration / 2;
    const s = split(d, mid, { track: "video", id: "v1" })!;
    expectPreserved(d, s.doc, ["v1"]);
    // Both halves keep the web-only fields of the clip that was cut.
    const { id: _i, timelineStart: _s, duration: _d, srcIn: _in, focusKeyframes: _f, ...rest } = d.tracks.video[0]!;
    for (const half of s.doc.tracks.video.slice(0, 2)) expect(half).toMatchObject(rest);

    const dup = duplicate(d, { track: "video", id: "v1" })!;
    expectPreserved(d, dup.doc, []);
    expect(dup.doc.tracks.video).toHaveLength(d.tracks.video.length + 1);

    if (d.tracks.video.length > 1) expectPreserved(d, moveVideo(d, "v2", -1), []);
    const firstText = d.tracks.text[0];
    if (firstText) expectPreserved(d, remove(d, { track: "text", id: firstText.id }), [firstText.id]);
  });

  it("trims keep the clip's own web-only fields and a valid camera path", () => {
    const d = make();
    for (const edge of ["start", "end"] as const) {
      const t = trimVideo(d, "v1", edge, 0.5, null);
      expectPreserved(d, t, ["v1"]);
      const { srcIn: _a, duration: _b, timelineStart: _c, focusKeyframes: _f, ...rest } = d.tracks.video[0]!;
      expect(t.tracks.video[0]).toMatchObject(rest);
    }
  });

  it("looks, volume, captions and text edits change only what they set", () => {
    const d = make();
    const look = setLook(d, ["v1"], { transitionOut: "slideLeft" });
    expectPreserved(d, look, ["v1"]);
    expect(look.tracks.video[0]).toEqual({ ...d.tracks.video[0], transitionOut: "slideLeft" });

    expectPreserved(d, setClipVolume(d, "video", "v1", 0.5), ["v1"]);
    const vol = setOriginalVolume(d, 0.4);
    expect(validateDoc(vol)).toBeNull();
    vol.tracks.video.forEach((c, i) => expect(c).toEqual({ ...d.tracks.video[i], volume: 0.4, muted: false }));

    const styled = styleCaptions(d, { color: "#20d68a" });
    expectPreserved(d, styled, d.tracks.caption.map((c) => c.id));
    styled.tracks.caption.forEach((c, i) => expect(c).toEqual({ ...d.tracks.caption[i], color: "#20d68a" }));

    const t1 = d.tracks.text[0];
    if (t1) {
      const moved = updateClip(d, "text", t1.id, { color: "#c8ff55" });
      expectPreserved(d, moved, [t1.id]);
      expect(moved.tracks.text[0]).toEqual({ ...t1, color: "#c8ff55" });
      const retyped = setTexts(d, "text", [{ id: t1.id, text: "Six lessons" }]);
      expect(retyped.tracks.text[0]).toMatchObject({ keyframes: t1.keyframes, gradient: t1.gradient, groupId: t1.groupId });
    }
  });

  it("adding text or media keeps everything that was there", () => {
    const d = make();
    const added = addText(d, 1, { text: "Hi", fontFamily: "Poppins", fontSizePct: 0.05, color: "#ffffff", bold: true, align: "center", x: 0.5, y: 0.5, bgColor: null });
    expectPreserved(d, added.doc, []);
    expectPreserved(d, insertMedia(d, { id: "new", kind: "image", durationSec: null }, 2).doc, []);
    expectPreserved(d, insertMedia(d, { id: "new", kind: "video", durationSec: 3 }, 2).doc, []);
  });
});

it("a start trim re-bases the Smart reframe path so the camera follows the same moment", () => {
  const d = autoclipEdit();
  const t = trimVideo(d, "v1", "start", 2, null);
  const kfs = t.tracks.video[0]!.focusKeyframes!;
  expect(kfs[0]!.t).toBe(0);
  expect(kfs.at(-1)!.t).toBe(6);
  // The middle keyframe (clip time 4) is now at 2.
  expect(kfs.some((k) => k.t === 2 && k.x === 0.6)).toBe(true);
  // A longer clip (negative trim) keeps its path untouched.
  const longer = trimVideo({ ...d, tracks: { ...d.tracks, video: [reframed("v1", 0, 8, 12)] } }, "v1", "start", -1, null);
  expect(longer.tracks.video[0]!.focusKeyframes).toEqual(d.tracks.video[0]!.focusKeyframes);
});
