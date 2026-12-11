// Auto Edit sound effects (Phase 2): whooshes on B-roll cuts, pops on motion
// graphics, a hit on punch-ins, a riser into the reveal. Generated with
// ElevenLabs Sound Effects on Clipiro's paid plan (decided with the music beds,
// 2026-12-04; scripts/generate-auto-edit-sfx.ts re-makes the pack). Each effect
// lives once in our bucket and is copied into the user's library when an edit
// uses it, like the music.

export type SfxKind = "whoosh" | "pop" | "riser" | "hit";

export interface SfxTrack {
  id: string;
  kind: SfxKind;
  title: string;
  /** Key in our media bucket. */
  s3Key: string;
  durationSec: number;
  /** Who licensed it and on what terms — kept for claim disputes. */
  licence: string;
}

export const AUTO_EDIT_SFX = [
  { id: "whoosh-soft", kind: "whoosh", title: "Soft whoosh", s3Key: "auto-edit-sfx/whoosh-soft.mp3", durationSec: 0.84, licence: "ElevenLabs Sound Effects, generated 2026-12-04 on Clipiro's paid plan" },
  { id: "whoosh-fast", kind: "whoosh", title: "Fast whoosh", s3Key: "auto-edit-sfx/whoosh-fast.mp3", durationSec: 0.73, licence: "ElevenLabs Sound Effects, generated 2026-12-04 on Clipiro's paid plan" },
  { id: "pop-bright", kind: "pop", title: "Bright pop", s3Key: "auto-edit-sfx/pop-bright.mp3", durationSec: 0.52, licence: "ElevenLabs Sound Effects, generated 2026-12-04 on Clipiro's paid plan" },
  { id: "pop-soft", kind: "pop", title: "Soft pop", s3Key: "auto-edit-sfx/pop-soft.mp3", durationSec: 0.52, licence: "ElevenLabs Sound Effects, generated 2026-12-04 on Clipiro's paid plan" },
  { id: "riser-tension", kind: "riser", title: "Tension riser", s3Key: "auto-edit-sfx/riser-tension.mp3", durationSec: 2.51, licence: "ElevenLabs Sound Effects, generated 2026-12-04 on Clipiro's paid plan" },
  { id: "hit-bass", kind: "hit", title: "Bass hit", s3Key: "auto-edit-sfx/hit-bass.mp3", durationSec: 0.84, licence: "ElevenLabs Sound Effects, generated 2026-12-04 on Clipiro's paid plan" },
  // Trend template pack (2026-12-11). Made by the same script; until it has run
  // on an environment the file is missing and an edit simply plays without it.
  { id: "click-ui", kind: "pop", title: "UI click", s3Key: "auto-edit-sfx/click-ui.mp3", durationSec: 0.4, licence: "ElevenLabs Sound Effects, generated on Clipiro's paid plan (trend pack)" },
  { id: "glitch-hit", kind: "hit", title: "Glitch hit", s3Key: "auto-edit-sfx/glitch-hit.mp3", durationSec: 0.6, licence: "ElevenLabs Sound Effects, generated on Clipiro's paid plan (trend pack)" },
  { id: "dhol-hit", kind: "hit", title: "Dhol hit", s3Key: "auto-edit-sfx/dhol-hit.mp3", durationSec: 0.7, licence: "ElevenLabs Sound Effects, generated on Clipiro's paid plan (trend pack)" },
  { id: "flash-impact", kind: "hit", title: "Flash impact", s3Key: "auto-edit-sfx/flash-impact.mp3", durationSec: 0.6, licence: "ElevenLabs Sound Effects, generated on Clipiro's paid plan (trend pack)" },
] as const satisfies readonly SfxTrack[];

export type SfxId = (typeof AUTO_EDIT_SFX)[number]["id"];

export function findSfx(id: string | null | undefined): SfxTrack | null {
  return AUTO_EDIT_SFX.find((s) => s.id === id) ?? null;
}

/** Template caps (PRD: "template caps on zooms, SFX and graphics per 10 s"). */
export const SFX_LIMITS = {
  /** At most this many effects in any 10-second window (2 starved a Listicle's point cards of their pops). */
  per10Sec: 3,
  /** Two effects closer than this blur into one. */
  minGapSec: 0.6,
} as const;
