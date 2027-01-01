import { runFFmpegArgs } from "@/utils/ffmpeg-render";
import { resolveFontFile } from "@/lib/editor/filtergraph";

// Every AI clip says so twice: a small "AI-generated" mark in the corner, and
// metadata that stays in the file. Both are made here, on our servers, so a
// client can't skip them.

export const AI_LABEL = "AI-generated";
/** IPTC's digital source type for media made by a trained model. */
const SOURCE_TYPE = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";

export interface Provenance { clipIds: string[]; models: string[]; date: Date }

export function provenanceText(p: Provenance): string {
  return `${AI_LABEL} with Clipiro; clip=${p.clipIds.join(",")}; model=${p.models.join(",")}; date=${p.date.toISOString().slice(0, 10)}; digitalSourceType=${SOURCE_TYPE}`;
}

/** FFmpeg output options that write the record (arguments, never a filter string). */
export function provenanceArgs(text: string): string[] {
  return ["-metadata", `comment=${text}`, "-metadata", `description=${text}`];
}

export function labelFilter(): string {
  const font = resolveFontFile("Poppins").replace(/\\/g, "/").replace(/:/g, "\\:");
  return `drawtext=fontfile='${font}':text='${AI_LABEL}':fontsize=max(12\\,min(w\\,h)/30):fontcolor=white@0.85:box=1:boxcolor=black@0.45:boxborderw=6:x=w-tw-16:y=16`;
}

export async function labelVideo(input: string, output: string, provenance: Provenance): Promise<void> {
  await runFFmpegArgs([
    "-y", "-i", input, "-map", "0:v:0", "-map", "0:a?",
    "-vf", labelFilter(),
    // One encoder thread: see the AVX-512 note in lib/editor/filtergraph.ts.
    "-threads", "1", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k",
    ...provenanceArgs(provenanceText(provenance)),
    "-movflags", "+faststart", output,
  ], 10 * 60_000);
}

/** The last picture of a clip, taken before the label goes on so it can start the next one. */
export async function lastFrame(input: string, output: string): Promise<void> {
  await runFFmpegArgs(["-y", "-sseof", "-0.5", "-i", input, "-update", "1", "-q:v", "2", output], 60_000);
}
