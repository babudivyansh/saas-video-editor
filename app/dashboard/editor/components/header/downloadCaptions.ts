import type { TimelineDoc } from "@/lib/editor/types";
import { captionsToSrt, captionsToText, captionsToVtt } from "@/lib/editor/srt";

export type CaptionFileFormat = "srt" | "vtt" | "txt";

const FORMATS: Record<CaptionFileFormat, { build: typeof captionsToSrt; mime: string }> = {
  srt: { build: captionsToSrt, mime: "application/x-subrip" },
  vtt: { build: captionsToVtt, mime: "text/vtt" },
  txt: { build: captionsToText, mime: "text/plain" },
};

/** Saves the caption track as a subtitle/transcript file through the browser. */
export function downloadCaptions(doc: TimelineDoc, name = "captions", format: CaptionFileFormat = "srt") {
  const { build, mime } = FORMATS[format];
  const body = build(doc.tracks.caption);
  if (!body) return;
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^\w\- ]+/g, "").trim() || "captions"}.${format}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Kept for existing callers. */
export function downloadCaptionsSrt(doc: TimelineDoc, name = "captions") {
  downloadCaptions(doc, name, "srt");
}
