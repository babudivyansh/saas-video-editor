// Auto Edit music beds. Only tracks we hold a licence for that covers our
// users posting the result to Instagram/YouTube/TikTok go here — never the
// editor's Jamendo search (CC tracks are often non-commercial, and a claim
// lands on the creator's account, not ours).
//
// Empty until the licensed library is bought (PRD open question); with no
// track for a mood the edit simply has no music bed. Each track lives once in
// our bucket and is COPIED into the user's library per edit (the clip must
// point at an Asset the user owns, and deleting it must never touch ours).

import type { MusicMood } from "./templates";

export interface MusicTrack {
  id: string;
  mood: Exclude<MusicMood, "none">;
  title: string;
  /** Key in our media bucket. */
  s3Key: string;
  durationSec: number;
  /** Who licensed it and on what terms — kept for claim disputes. */
  licence: string;
}

export const AUTO_EDIT_MUSIC: readonly MusicTrack[] = [];

/** A stable pick per project, so a retry or a re-render keeps the same track. */
export function pickMusicTrack(mood: MusicMood, seed: string, library: readonly MusicTrack[] = AUTO_EDIT_MUSIC): MusicTrack | null {
  if (mood === "none") return null;
  const pool = library.filter((t) => t.mood === mood);
  if (pool.length === 0) return null;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return pool[h % pool.length]!;
}
