// Keyframes for placed clips — images/stickers and overlay videos (editor
// Phase 4). One piecewise-linear curve per property, used by the live
// preview (placeStateAt) and the export (placeExpr builds the same curve as
// an ffmpeg expression in t). Mirrors the text keyframes in
// lib/editor/keyframes.ts, with rotation added and scale as a multiplier of
// the clip's own size. Pure: no DOM, no server imports.

import type { ImageClip, OverlayClip, PlaceKeyframe } from "./timeline";
import { MAX_PLACE_KEYFRAMES } from "./timeline";

export type PlacedClip = ImageClip | OverlayClip;
export type PlaceProp = "x" | "y" | "scale" | "opacity" | "rotation";
export type PlaceState = Omit<PlaceKeyframe, "t">;

/** The static placement a clip has with no keyframes. */
export function placeBase(clip: PlacedClip): PlaceState {
  return { x: clip.x, y: clip.y, scale: 1, opacity: clip.opacity ?? 1, rotation: clip.rotationDeg ?? 0 };
}

/** Interpolated placement at clip-local time `local`. */
export function placeStateAt(clip: PlacedClip, local: number): PlaceState {
  const kfs = clip.keyframes;
  if (!kfs || kfs.length === 0) return placeBase(clip);
  const pick = (k: PlaceKeyframe): PlaceState => ({ x: k.x, y: k.y, scale: k.scale, opacity: k.opacity, rotation: k.rotation });
  if (local <= kfs[0]!.t) return pick(kfs[0]!);
  const last = kfs[kfs.length - 1]!;
  if (local >= last.t) return pick(last);
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i]!;
    const b = kfs[i + 1]!;
    if (local >= a.t && local <= b.t) {
      const f = b.t > a.t ? (local - a.t) / (b.t - a.t) : 0;
      const lerp = (p: PlaceProp) => a[p] + (b[p] - a[p]) * f;
      return { x: lerp("x"), y: lerp("y"), scale: lerp("scale"), opacity: lerp("opacity"), rotation: lerp("rotation") };
    }
  }
  return placeBase(clip);
}

/** Adds or replaces the keyframe at `local` (within 1/30 s), keeping order and the cap. */
export function setPlaceKeyframe(clip: PlacedClip, local: number, patch: Partial<PlaceState> = {}): PlaceKeyframe[] {
  const t = Math.max(0, Math.min(clip.duration, Math.round(local * 1000) / 1000));
  const current = placeStateAt(clip, t);
  const kfs = (clip.keyframes ?? []).filter((k) => Math.abs(k.t - t) > 1 / 30);
  return [...kfs, { t, ...current, ...patch }].sort((a, b) => a.t - b.t).slice(0, MAX_PLACE_KEYFRAMES);
}

export function removePlaceKeyframe(clip: PlacedClip, local: number): PlaceKeyframe[] | undefined {
  const next = (clip.keyframes ?? []).filter((k) => Math.abs(k.t - local) > 1 / 30);
  return next.length > 0 ? next : undefined;
}

/** Is there a keyframe at clip-local `local`? */
export function hasPlaceKeyframeAt(clip: PlacedClip, local: number): boolean {
  return (clip.keyframes ?? []).some((k) => Math.abs(k.t - local) <= 1 / 30);
}

/**
 * Turns a placement edit into the clip patch: with keyframes, it writes the
 * keyframe at the playhead (CapCut's behaviour once a property is animated);
 * without, it changes the static fields.
 */
export function placementPatch(clip: PlacedClip, local: number, patch: Partial<PlaceState>): Partial<PlacedClip> {
  if (clip.keyframes?.length) return { keyframes: setPlaceKeyframe(clip, local, patch) };
  const out: Partial<PlacedClip> = {};
  if (patch.x !== undefined) out.x = patch.x;
  if (patch.y !== undefined) out.y = patch.y;
  if (patch.opacity !== undefined) out.opacity = patch.opacity;
  if (patch.rotation !== undefined) out.rotationDeg = Math.round(patch.rotation) === 0 ? undefined : Math.round(patch.rotation);
  if (patch.scale !== undefined) out.scalePct = clip.scalePct * patch.scale;
  return out;
}

/**
 * ffmpeg expression for `prop` in t, piecewise-linear like placeStateAt.
 * `origin` is where clip-local 0 sits on the stream's own clock: the clip's
 * timelineStart for filters that see the timeline clock (overlay x/y, a
 * looped image), 0 for filters before an overlay's setpts shift.
 */
export function placeExpr(clip: PlacedClip, prop: PlaceProp, origin: number, fmt: (n: number) => string | number = (n) => Math.round(n * 10000) / 10000): string {
  const kfs = clip.keyframes ?? [];
  if (kfs.length === 0) return String(fmt(placeBase(clip)[prop]));
  const T = (k: PlaceKeyframe) => origin + k.t;
  let expr = String(fmt(kfs[kfs.length - 1]![prop]));
  for (let i = kfs.length - 2; i >= 0; i--) {
    const a = kfs[i]!;
    const b = kfs[i + 1]!;
    const span = Math.max(1e-6, b.t - a.t);
    const seg = `${fmt(a[prop])}+(${fmt(b[prop] - a[prop])})*(t-${fmt(T(a))})/${fmt(span)}`;
    expr = `if(lt(t,${fmt(T(b))}),${seg},${expr})`;
  }
  return `if(lt(t,${fmt(T(kfs[0]!))}),${fmt(kfs[0]![prop])},${expr})`;
}

/** Whether a property actually changes across the keyframes. */
export function placeAnimates(clip: PlacedClip, prop: PlaceProp): boolean {
  const kfs = clip.keyframes ?? [];
  return kfs.length > 1 && kfs.some((k) => Math.abs(k[prop] - kfs[0]![prop]) > 1e-6);
}

const isPlaced = (c: { type: string }): c is PlacedClip => c.type === "image" || c.type === "overlay";

/** Keeps at most the cap, always keeping the first and last. */
function capKeyframes(kfs: PlaceKeyframe[]): PlaceKeyframe[] {
  if (kfs.length <= MAX_PLACE_KEYFRAMES) return kfs;
  const out: PlaceKeyframe[] = [];
  for (let k = 0; k < MAX_PLACE_KEYFRAMES; k++) out.push(kfs[Math.round((k * (kfs.length - 1)) / (MAX_PLACE_KEYFRAMES - 1))]!);
  return out;
}

/**
 * The keyframes a placed clip keeps when it is cut down to clip-local
 * [from, to] (split, trim, Q/W, a ripple cut taking its head or tail): the
 * ones inside, re-timed to the new start, plus a keyframe at each new edge
 * holding the interpolated value there, so the motion inside the kept part is
 * unchanged. A patch to spread onto the clip; {} for clips without keyframes.
 */
export function placeKeyframesWindow(clip: { type: string }, from: number, to: number): { keyframes?: PlaceKeyframe[] } {
  if (!isPlaced(clip) || !clip.keyframes?.length) return {};
  const len = Math.max(0, to - from);
  const inside = clip.keyframes
    .filter((k) => k.t > from + 1e-6 && k.t < to - 1e-6)
    .map((k) => ({ ...k, t: Math.round((k.t - from) * 1000) / 1000 }));
  const edge = (local: number, t: number): PlaceKeyframe => ({ t, ...placeStateAt(clip, local) });
  return { keyframes: capKeyframes([edge(from, 0), ...inside, edge(to, Math.round(len * 1000) / 1000)]) };
}

/**
 * The keyframes left when clip-local [from, to] is cut out of the middle of a
 * placed clip that stays one clip (a ripple cut inside an image/sticker):
 * the part after the cut moves back by its length.
 */
export function placeKeyframesCut(clip: { type: string }, from: number, to: number): { keyframes?: PlaceKeyframe[] } {
  if (!isPlaced(clip) || !clip.keyframes?.length) return {};
  const len = to - from;
  const before = clip.keyframes.filter((k) => k.t <= from);
  const after = clip.keyframes.filter((k) => k.t >= to).map((k) => ({ ...k, t: Math.round((k.t - len) * 1000) / 1000 }));
  // The cut is a jump: the pose just before it, then the pose from just
  // after it, a millisecond apart (keyframes can't hold two values at once).
  const edgeBefore = Math.max(0, Math.round((from - 0.001) * 1000) / 1000);
  const joined = [
    ...before.filter((k) => k.t < edgeBefore - 1e-6),
    { t: edgeBefore, ...placeStateAt(clip, Math.max(0, from - 0.001)) },
    { t: Math.round(from * 1000) / 1000, ...placeStateAt(clip, to) },
    ...after.filter((k) => k.t > from + 1e-6),
  ];
  return { keyframes: capKeyframes(joined.sort((a, b) => a.t - b.t)) };
}
