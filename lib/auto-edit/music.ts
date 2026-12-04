// Auto Edit music beds. Only tracks we hold a licence for that covers our
// users posting the result to Instagram/YouTube/TikTok go here — never the
// editor's Jamendo search (CC tracks are often non-commercial, and a claim
// lands on the creator's account, not ours).
//
// Decided 2026-12-04: the beds are generated with ElevenLabs Music on
// Clipiro's paid plan (scripts/generate-auto-edit-music.ts re-makes them),
// 2 instrumental tracks per mood the recipes use (cinematic, hype, playful and
// dreamy added for the Phase 2 templates). Each track lives once in our
// bucket and is COPIED into the user's library per edit (the clip must point
// at an Asset the user owns, and deleting it must never touch ours).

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

export const AUTO_EDIT_MUSIC: readonly MusicTrack[] = [
  { id: "energetic-drive", mood: "energetic", title: "Drive", s3Key: "auto-edit-music/energetic-drive.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "energetic-pulse", mood: "energetic", title: "Pulse", s3Key: "auto-edit-music/energetic-pulse.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "calm-still-water", mood: "calm", title: "Still Water", s3Key: "auto-edit-music/calm-still-water.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "calm-paper-light", mood: "calm", title: "Paper Light", s3Key: "auto-edit-music/calm-paper-light.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "warm-golden-hour", mood: "warm", title: "Golden Hour", s3Key: "auto-edit-music/warm-golden-hour.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "warm-old-letters", mood: "warm", title: "Old Letters", s3Key: "auto-edit-music/warm-old-letters.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "upbeat-bright-side", mood: "upbeat", title: "Bright Side", s3Key: "auto-edit-music/upbeat-bright-side.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "upbeat-checklist", mood: "upbeat", title: "Checklist", s3Key: "auto-edit-music/upbeat-checklist.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "cinematic-wide-open", mood: "cinematic", title: "Wide Open", s3Key: "auto-edit-music/cinematic-wide-open.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "cinematic-golden-road", mood: "cinematic", title: "Golden Road", s3Key: "auto-edit-music/cinematic-golden-road.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "hype-grind", mood: "hype", title: "Grind", s3Key: "auto-edit-music/hype-grind.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "hype-rise-up", mood: "hype", title: "Rise Up", s3Key: "auto-edit-music/hype-rise-up.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "playful-silly-walk", mood: "playful", title: "Silly Walk", s3Key: "auto-edit-music/playful-silly-walk.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "playful-bop", mood: "playful", title: "Bop", s3Key: "auto-edit-music/playful-bop.mp3", durationSec: 60, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "dreamy-soft-focus", mood: "dreamy", title: "Soft Focus", s3Key: "auto-edit-music/dreamy-soft-focus.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
  { id: "dreamy-pastel-sky", mood: "dreamy", title: "Pastel Sky", s3Key: "auto-edit-music/dreamy-pastel-sky.mp3", durationSec: 60.1, licence: "ElevenLabs Music (music_v1), generated 2026-12-04 on Clipiro's paid plan" },
];

/** A stable pick per project, so a retry or a re-render keeps the same track. */
export function pickMusicTrack(mood: MusicMood, seed: string, library: readonly MusicTrack[] = AUTO_EDIT_MUSIC): MusicTrack | null {
  if (mood === "none") return null;
  const pool = library.filter((t) => t.mood === mood);
  if (pool.length === 0) return null;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return pool[h % pool.length]!;
}
