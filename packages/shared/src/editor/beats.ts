// Beat (onset) detection from a peak envelope (editor Phase 6). Pure: the
// editor feeds it the per-window peaks it already decodes for waveforms
// (AudioWaveform.loadPeaks, 50 peaks/s) and gets onset times in seconds.
//
// Method: the positive change in level between windows (spectral flux on a
// single band), smoothed, then the local maxima that stand out above a moving
// threshold, at least `minGapSec` apart. Good for drum hits and cuts to the
// beat; not a tempo tracker.

export function detectOnsets(
  peaks: ArrayLike<number>,
  peaksPerSecond: number,
  opts: { minGapSec?: number; sensitivity?: number; from?: number; to?: number } = {},
): number[] {
  const minGap = opts.minGapSec ?? 0.25;
  const k = opts.sensitivity ?? 1.4; // higher = fewer, stronger beats
  const n = peaks.length;
  if (n < 3) return [];
  const flux = new Float32Array(n);
  for (let i = 1; i < n; i++) flux[i] = Math.max(0, peaks[i]! - peaks[i - 1]!);

  const win = Math.max(1, Math.round(peaksPerSecond * 0.5)); // half-second context
  const out: number[] = [];
  let last = -Infinity;
  const fromI = Math.max(1, Math.floor((opts.from ?? 0) * peaksPerSecond));
  const toI = Math.min(n - 1, Math.ceil((opts.to ?? n / peaksPerSecond) * peaksPerSecond));
  for (let i = fromI; i < toI; i++) {
    const f = flux[i]!;
    if (f <= 0 || f < flux[i - 1]! || f < flux[i + 1]!) continue;
    let sum = 0;
    let sq = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) {
      sum += flux[j]!;
      sq += flux[j]! * flux[j]!;
      cnt++;
    }
    const mean = sum / cnt;
    const sd = Math.sqrt(Math.max(0, sq / cnt - mean * mean));
    if (f < mean + k * sd || f < 0.02) continue;
    const t = i / peaksPerSecond;
    if (t - last < minGap) continue;
    out.push(Math.round(t * 1000) / 1000);
    last = t;
  }
  return out;
}
