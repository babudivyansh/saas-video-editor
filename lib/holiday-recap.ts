// "Your year in 60 seconds": turns up to six of a user's 2026 clips into an
// ordinary editor project — ten seconds of each, a month label and title over
// every one, and a closing line. Pure, so the document can be checked by
// validateDoc in the tests; the route adopts the clips and saves it.

import { fitTitle } from "@/lib/auto-edit/assemble";
import type { TextClip, TimelineDoc, VideoClip } from "@/lib/editor/types";
import type { HolidaySeason } from "@/lib/holiday-calendar";

export const RECAP_YEAR_START = new Date("2026-01-01T00:00:00+05:30");
export const RECAP_YEAR_END = new Date("2027-01-01T00:00:00+05:30");
export const RECAP_MAX_CLIPS = 6;
/** How many of the year's best the picker offers. */
export const RECAP_CANDIDATES = 12;
const SECONDS_EACH = 10;
const OUTRO_SEC = 2.5;
const TITLE_MAX = 60;

export interface RecapClip {
  assetId: string;
  title: string | null;
  durationSec: number;
  aspectRatio: string;
  createdAt: Date;
}

export function recapMonth(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "Asia/Kolkata" }).format(d);
}

export function recapOutro(season: HolidaySeason): string {
  return season === "xmas" ? "Merry Christmas from my channel" : "See you in 2027";
}

/** Clips in the order the year happened. */
export function buildRecapDoc(clips: RecapClip[], season: HolidaySeason, newId: () => string): TimelineDoc {
  const ordered = [...clips].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(0, RECAP_MAX_CLIPS);
  const accent = season === "xmas" ? "#ffd23f" : "#c8ff55";
  const video: VideoClip[] = [];
  const text: TextClip[] = [];
  let at = 0;
  ordered.forEach((c, i) => {
    const duration = Math.round(Math.min(SECONDS_EACH, c.durationSec) * 1000) / 1000;
    const last = i === ordered.length - 1;
    video.push({
      id: newId(), type: "video", timelineStart: at, duration, assetId: c.assetId, srcIn: 0, volume: 1, muted: false,
      // Wide or square clips show whole, over a blurred copy of themselves.
      ...(c.aspectRatio === "9:16" ? {} : { fit: "fit" as const }),
      ...(last ? { fadeOut: 0.6 } : {}),
    });
    const base = { type: "text" as const, timelineStart: at, bold: true, align: "center" as const, x: 0.5, bgColor: null };
    const show = Math.min(3, duration);
    text.push({
      ...base, id: newId(), name: "Recap month", duration: show, text: recapMonth(c.createdAt).toUpperCase(),
      fontFamily: "Montserrat", fontSizePct: 0.03, color: accent, y: 0.12, strokeColor: "#000000", strokeWidthPct: 0.004,
      entrance: { type: "pop", duration: 0.4, delay: 0 },
    });
    const title = c.title?.trim().slice(0, TITLE_MAX);
    if (title) {
      // The export doesn't wrap text, so the title is split into lines here.
      const { lines, fontSizePct } = fitTitle(title, "Montserrat", 0.036);
      const groupId = lines.length > 1 ? newId() : undefined;
      lines.forEach((line, n) => {
        text.push({
          ...base, id: newId(), ...(groupId ? { groupId } : {}), name: "Recap title", duration: show, text: line,
          fontFamily: "Montserrat", fontSizePct, color: "#ffffff", y: Math.round((0.185 + n * fontSizePct * 1.18) * 1000) / 1000,
          strokeColor: "#000000", strokeWidthPct: 0.004, entrance: { type: "pop", duration: 0.4, delay: 0.1 },
        });
      });
    }
    at = Math.round((at + duration) * 1000) / 1000;
  });
  const outro = Math.min(OUTRO_SEC, at);
  const end = fitTitle(recapOutro(season), "Montserrat", 0.05);
  end.lines.forEach((line, n) => {
    text.push({
      type: "text", id: newId(), name: "Recap ending", timelineStart: Math.max(0, Math.round((at - outro) * 1000) / 1000), duration: outro,
      text: line, fontFamily: "Montserrat", fontSizePct: end.fontSizePct, color: accent, bold: true, align: "center", x: 0.5,
      y: Math.round((0.5 + (n - (end.lines.length - 1) / 2) * end.fontSizePct * 1.35) * 1000) / 1000,
      bgColor: "#071006", entrance: { type: "pop", duration: 0.5, delay: 0 },
    });
  });
  return { version: 1, aspect: "9:16", fps: 30, normalizeAudio: true, tracks: { video, text, audio: [], image: [], caption: [], overlay: [] } };
}
