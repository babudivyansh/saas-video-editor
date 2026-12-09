// The free utilities' ffmpeg settings, shared by the web tools
// (app/api/tools/{video-compressor,mp3-converter,audio-balancer}) and the
// app's versions of them (lib/mobile/utilities.ts, TOOL-T6), so both make the
// same file from the same choice.

/** Compression strength → x264 CRF. Higher CRF = smaller file, lower quality. */
export const COMPRESS_CRF: Record<string, string> = { maximum: "36", high: "32", medium: "28", low: "24", minimal: "20" };
export const COMPRESS_HEIGHT: Record<string, number> = { "1080p": 1080, "720p": 720, "480p": 480, "360p": 360, "240p": 240 };

/** MP3 quality presets → constant bitrate. */
export const MP3_BITRATE: Record<string, string> = { minimum: "64k", low: "128k", medium: "192k", high: "256k", maximum: "320k" };

export const BALANCE_FILTERS: Record<string, string[]> = {
  "left-only": ["-af", "pan=stereo|c0=c0|c1=c0"],
  // EBU R128 loudness normalisation — shown as "Normalise loudness" in the UI.
  "balance-center": ["-af", "loudnorm=I=-23:TP=-2:LRA=7"],
  "right-only": ["-af", "pan=stereo|c0=c1|c1=c1"],
};

/**
 * `-2` keeps the width even (x264 requires it) and the aspect ratio intact;
 * min() never upscales a source that is already smaller than the target.
 */
export function compressArgs(input: string, output: string, quality = "medium", resolution = "original"): string[] {
  const crf = COMPRESS_CRF[quality] ?? COMPRESS_CRF.medium!;
  const h = COMPRESS_HEIGHT[resolution];
  const scale = h ? ["-vf", `scale=-2:'min(${h},ih)'`] : [];
  return ["-y", "-i", input, ...scale, "-c:v", "libx264", "-crf", crf, "-preset", "fast", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", output];
}

export function mp3Args(input: string, output: string, quality = "medium"): string[] {
  const bitrate = MP3_BITRATE[quality] ?? MP3_BITRATE.medium!;
  return ["-y", "-i", input, "-vn", "-acodec", "libmp3lame", "-b:a", bitrate, output];
}

export function balanceArgs(input: string, output: string, mode = "balance-center"): string[] {
  const filter = BALANCE_FILTERS[mode] ?? BALANCE_FILTERS["balance-center"]!;
  return ["-y", "-i", input, ...filter, "-acodec", "libmp3lame", "-q:a", "2", output];
}
