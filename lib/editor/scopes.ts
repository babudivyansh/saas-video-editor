// Colour scopes from RGBA pixels (editor Phase 9). Pure, so the maths is
// unit-tested: the editor feeds it a small copy of the graded preview frame.
//   - histogram: how many pixels at each brightness (luma, 64 bins)
//   - waveform: for each column of the picture, the spread of brightness
//   - vectorscope: the colour (Cb/Cr) of every pixel, saturation = distance
//     from the centre, hue = angle

export interface Scopes {
  histogram: Uint32Array; // 64 bins
  waveform: Uint32Array; // cols × 64 rows, row 0 = black
  waveformCols: number;
  vectorscope: Uint32Array; // 64 × 64, centre = neutral grey
}

const BINS = 64;

export function computeScopes(rgba: Uint8ClampedArray, width: number, height: number, waveformCols = 64): Scopes {
  const histogram = new Uint32Array(BINS);
  const waveform = new Uint32Array(waveformCols * BINS);
  const vectorscope = new Uint32Array(BINS * BINS);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
      // BT.601, as ffmpeg's scopes use for SD/HD previews.
      const yl = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = -0.168736 * r - 0.331264 * g + 0.5 * b; // -128..128
      const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
      // A tiny epsilon keeps exact bin edges (neutral grey) from falling a bin low.
      const bin = Math.min(BINS - 1, Math.floor((yl / 256) * BINS + 1e-6));
      histogram[bin]!++;
      const col = Math.min(waveformCols - 1, Math.floor((x / width) * waveformCols));
      waveform[col * BINS + bin]!++;
      const vx = Math.min(BINS - 1, Math.max(0, Math.floor(((cb + 128) / 256) * BINS + 1e-6)));
      const vy = Math.min(BINS - 1, Math.max(0, Math.floor(((128 - cr) / 256) * BINS + 1e-6)));
      vectorscope[vy * BINS + vx]!++;
    }
  }
  return { histogram, waveform, waveformCols, vectorscope };
}

export const SCOPE_BINS = BINS;
