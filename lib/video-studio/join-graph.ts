// The FFmpeg job that turns scenes into one video: every scene cut or held to
// its exact length, at one size and frame rate, with even sound.

export interface JoinInput { file: string; kind: "image" | "video"; seconds: number; hasAudio: boolean }

const FPS = 30;
/** Long enough to hide a click at a cut, too short to hear as a fade. */
const EDGE = 0.03;

export function joinArgs(inputs: readonly JoinInput[], size: { w: number; h: number }, output: string, metadata: readonly string[]): string[] {
  const { w, h } = size;
  const args = ["-y"];
  const filters: string[] = [];
  for (const [i, s] of inputs.entries()) {
    args.push("-i", s.file);
    const fill = (k: number) => `scale=${w * k}:${h * k}:force_original_aspect_ratio=increase,crop=${w * k}:${h * k},setsar=1`;
    filters.push(s.kind === "image"
      // A slow push in, drawn at twice the size so it doesn't shake.
      ? `[${i}:v]${fill(2)},zoompan=z='1+0.08*on/${s.seconds * FPS}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${s.seconds * FPS}:s=${w}x${h}:fps=${FPS},trim=duration=${s.seconds},setpts=PTS-STARTPTS,format=yuv420p[v${i}]`
      : `[${i}:v]${fill(1)},fps=${FPS},tpad=stop_mode=clone:stop_duration=${s.seconds},trim=duration=${s.seconds},setpts=PTS-STARTPTS,format=yuv420p[v${i}]`);
    filters.push(s.hasAudio
      ? `[${i}:a]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${s.seconds},asetpts=PTS-STARTPTS,afade=t=in:d=${EDGE},afade=t=out:st=${s.seconds - EDGE}:d=${EDGE}[a${i}]`
      : `anullsrc=r=48000:cl=stereo,aformat=sample_fmts=fltp,atrim=duration=${s.seconds}[a${i}]`);
  }
  filters.push(`${inputs.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${inputs.length}:v=1:a=1[v][a]`);
  return [
    ...args, "-filter_complex", filters.join(";"), "-map", "[v]", "-map", "[a]",
    // One encoder thread: see the AVX-512 note in lib/editor/filtergraph.ts.
    "-threads", "1", "-c:v", "libx264", "-preset", "fast", "-crf", "18",
    "-c:a", "aac", "-b:a", "192k", ...metadata, "-movflags", "+faststart", output,
  ];
}
