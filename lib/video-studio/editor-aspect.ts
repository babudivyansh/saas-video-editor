import type { TimelineDoc } from "@/lib/editor/types";

/** The editor frame closest to a clip's shape: its real size when known, else the shape asked for. */
export function editorAspect(shape: string | null, width: number | null, height: number | null): TimelineDoc["aspect"] {
  const [w, h] = width && height ? [width, height] : (shape ?? "9:16").split(":").map(Number);
  const ratio = w / h;
  if (ratio >= 1.3) return "16:9";
  return ratio <= 0.8 ? "9:16" : "1:1";
}
