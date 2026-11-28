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
