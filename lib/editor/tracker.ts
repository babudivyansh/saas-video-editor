// Point tracking for "Pin to object" (editor Phase 9). Pure, so it is
// unit-tested without a browser: the editor decodes small greyscale frames of
// the main video and this follows a patch through them by template matching
// (sum of absolute differences) in a window around the last position.
// The template is refreshed from the match every few frames so slow changes
// (turning, lighting) don't make it drift off, with the first patch blended
// in to resist sliding onto the background.

export interface GrayFrame {
  data: Uint8Array; // one byte per pixel, row-major
  width: number;
  height: number;
}

export interface TrackOptions {
  /** Half-size of the square patch, px. */
  radius?: number;
  /** How far the patch may move between frames, px. */
  search?: number;
  /** Refresh the template every N frames (0 = never). */
  refreshEvery?: number;
}

function cut(f: GrayFrame, cx: number, cy: number, r: number): Uint8Array {
  const size = r * 2 + 1;
  const out = new Uint8Array(size * size);
  for (let y = -r; y <= r; y++) {
    const yy = Math.min(f.height - 1, Math.max(0, cy + y));
    for (let x = -r; x <= r; x++) {
      const xx = Math.min(f.width - 1, Math.max(0, cx + x));
      out[(y + r) * size + (x + r)] = f.data[yy * f.width + xx]!;
    }
  }
  return out;
}

function sad(f: GrayFrame, cx: number, cy: number, tpl: Uint8Array, r: number, limit: number): number {
  const size = r * 2 + 1;
  let sum = 0;
  for (let y = -r; y <= r; y++) {
    const yy = Math.min(f.height - 1, Math.max(0, cy + y));
    const row = yy * f.width;
    for (let x = -r; x <= r; x++) {
      const xx = Math.min(f.width - 1, Math.max(0, cx + x));
      sum += Math.abs(f.data[row + xx]! - tpl[(y + r) * size + (x + r)]!);
    }
    // Strictly worse than the best so far: stop early. (Stopping at equal let
    // a partial sum tie with the best and win the smaller-move tie-break.)
    if (sum > limit) return sum;
  }
  return sum;
}

/**
 * Follows the patch centred at (x0, y0) in frames[0] through every frame.
 * Returns one centre per frame, in pixels.
 */
export function trackPoint(frames: GrayFrame[], x0: number, y0: number, opts: TrackOptions = {}): { x: number; y: number }[] {
  if (frames.length === 0) return [];
  const r = opts.radius ?? 8;
  const search = opts.search ?? 12;
  const refreshEvery = opts.refreshEvery ?? 5;
  const first = cut(frames[0]!, Math.round(x0), Math.round(y0), r);
  let tpl = first;
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const out = [{ x: cx, y: cy }];
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i]!;
    let best = Infinity;
    let bx = cx;
    let by = cy;
    for (let dy = -search; dy <= search; dy++) {
      for (let dx = -search; dx <= search; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= f.width || y >= f.height) continue;
        const s = sad(f, x, y, tpl, r, best);
        // Ties go to the smaller move, so a flat patch stays put.
        if (s < best || (s === best && Math.abs(dx) + Math.abs(dy) < Math.abs(bx - cx) + Math.abs(by - cy))) {
          best = s;
          bx = x;
          by = y;
        }
      }
    }
    cx = bx;
    cy = by;
    out.push({ x: cx, y: cy });
    if (refreshEvery && i % refreshEvery === 0) {
      const fresh = cut(f, cx, cy, r);
      tpl = fresh.map((v, k) => Math.round(v * 0.7 + first[k]! * 0.3)) as Uint8Array;
    }
  }
  return out;
}

/** Evenly spaced indexes (always including the first and last) for at most `max` keyframes. */
export function keyframeIndexes(count: number, max: number): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (let k = 0; k < max; k++) out.add(Math.round((k * (count - 1)) / (max - 1)));
  return [...out];
}
