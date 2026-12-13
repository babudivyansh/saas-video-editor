import { z } from "zod";

// Projects tab. Shapes follow the web's Project / Clip rows (prisma/schema.prisma)
// so Phase 5's /api/mobile/v1/projects and /clips can return them directly.

export const projectKindSchema = z.enum(["autoclip", "editor"]);
/** Project.status on the web. */
export const projectStatusSchema = z.enum(["draft", "processing", "rendering", "completed", "failed"]);
/** Clip.status on the web. */
export const clipStatusSchema = z.enum(["queued", "rendering", "ready", "failed"]);
export const clipAspectSchema = z.enum(["9:16", "16:9", "1:1", "4:5"]);
export type ClipAspect = z.infer<typeof clipAspectSchema>;

/**
 * Editing checklist behind a draft's progress: each step done = 20%.
 * New backend work (decided 2026-10-01: "build it and flag it") — Phase 5
 * computes it server-side from the editor doc.
 */
export const DRAFT_STEPS = ["media", "trim", "captions", "audio", "text"] as const;
export const draftStepSchema = z.enum(DRAFT_STEPS);
export const draftProgress = (done: readonly string[]) => Math.round((new Set(done.filter((d) => (DRAFT_STEPS as readonly string[]).includes(d))).size / DRAFT_STEPS.length) * 100);

export const projectSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: projectKindSchema,
  status: projectStatusSchema,
  aspect: clipAspectSchema,
  thumbnailUrl: z.string(),
  clipCount: z.number().int().nonnegative(),
  /** Seconds of the edit (drafts) or the source video. */
  durationSec: z.number().nonnegative(),
  updatedAt: z.string(),
  /** Drafts only: finished checklist steps. */
  draftSteps: z.array(draftStepSchema).optional(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const clipSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  /** Generation order, 1-based ("#1"). */
  rank: z.number().int().positive(),
  title: z.string(),
  /** Virality 0–99 (lib/virality-score.ts); null until scored. */
  score: z.number().int().min(0).max(99).nullable(),
  durationSec: z.number().nonnegative(),
  aspect: clipAspectSchema,
  status: clipStatusSchema,
  thumbnailUrl: z.string(),
  favorite: z.boolean(),
  failureReason: z.string().nullable(),
});
export type Clip = z.infer<typeof clipSchema>;

export const projectDetailSchema = projectSummarySchema.extend({ clips: z.array(clipSchema) });
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

/** Projects-tab filter chips (decision 2026-10-02 A: shapes, not platforms; the two statuses are PROJ-002). */
export const PROJECT_FILTERS = [
  { id: "all", label: "All" },
  { id: "drafts", label: "Drafts" },
  { id: "processing", label: "Processing" },
  { id: "failed", label: "Failed" },
  { id: "vertical", label: "Shorts & Reels" },
  { id: "wide", label: "Videos" },
  { id: "square", label: "Square" },
] as const;
export type ProjectFilter = (typeof PROJECT_FILTERS)[number]["id"];
export const FILTER_ASPECT: Partial<Record<ProjectFilter, ClipAspect>> = { vertical: "9:16", wide: "16:9", square: "1:1" };

export const PROJECT_SORTS = [
  { id: "recent", label: "Recent" },
  { id: "oldest", label: "Oldest" },
  { id: "name", label: "Name" },
  { id: "clips", label: "Most clips" },
] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number]["id"];

export function sortProjects<T extends ProjectSummary>(list: T[], sort: ProjectSort): T[] {
  const by: Record<ProjectSort, (a: T, b: T) => number> = {
    recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    oldest: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
    name: (a, b) => a.title.localeCompare(b.title),
    clips: (a, b) => b.clipCount - a.clipCount,
  };
  return [...list].sort(by[sort]);
}

/** Score-spread buckets, best first. */
export const SCORE_BUCKETS = [
  { label: "90+", min: 90 },
  { label: "80s", min: 80 },
  { label: "70s", min: 70 },
  { label: "60s", min: 60 },
  { label: "<60", min: 0 },
] as const;
export function scoreSpread(clips: Pick<Clip, "score">[]): number[] {
  const counts = SCORE_BUCKETS.map(() => 0);
  for (const c of clips) {
    if (c.score == null) continue;
    const i = SCORE_BUCKETS.findIndex((b) => c.score! >= b.min);
    counts[i] = (counts[i] ?? 0) + 1;
  }
  return counts;
}

// ── Mobile API (/api/mobile/v1/projects, /clips) ───────────────────────────

/**
 * GET /projects?q=&sort=&drafts=1&status=processing|failed&cursor= — started AutoClip runs and editor
 * projects. `total` counts every match, not just this page.
 */
export const projectsPageSchema = z.object({ projects: z.array(projectSummarySchema), nextCursor: z.string().nullable(), total: z.number().int().nonnegative() });
export const projectSortSchema = z.enum(["recent", "oldest", "name", "clips"]);
/** "processing": still working (queued, analysing or rendering). */
export const projectStatusFilterSchema = z.enum(["processing", "failed", "active"]);
export type ProjectStatusFilter = z.infer<typeof projectStatusFilterSchema>;
export type ProjectListOptions = { q?: string; sort?: ProjectSort; drafts?: boolean; status?: ProjectStatusFilter; cursor?: string | null };
/** GET /clips?aspect=&favorites=1&q=&cursor= — newest first. */
export const clipsPageSchema = z.object({ clips: z.array(clipSchema), nextCursor: z.string().nullable(), total: z.number().int().nonnegative() });
export type ClipListOptions = { aspect?: ClipAspect | null; favorites?: boolean; q?: string; cursor?: string | null };

/** POST /projects/delete, /clips/delete — several at once (the multi-select screens). */
export const MAX_BULK = 50;
export const bulkDeleteRequest = z.object({ ids: z.array(z.string().min(1)).min(1, "Pick something to delete").max(MAX_BULK, `Delete up to ${MAX_BULK} at a time`) });
/** `skipped`: clips still rendering, captioning or dubbing, which can't be deleted yet. */
export const bulkDeleteResponse = z.object({ deleted: z.number().int().nonnegative(), skipped: z.number().int().nonnegative() });
export type BulkDeleteResult = z.infer<typeof bulkDeleteResponse>;

/** What a clip's virality score is made of (lib/virality-score.ts), each 0–99 like the score. */
export const scoreBreakdownSchema = z.object({
  hook: z.number(),
  pacing: z.number(),
  payoff: z.number(),
  engagement: z.number(),
  audio: z.number(),
  speechRate: z.number(),
  silence: z.number(),
});
export type ScoreBreakdown = z.infer<typeof scoreBreakdownSchema>;

/** GET /clips/:id */
export const clipDetailSchema = clipSchema.extend({
  projectTitle: z.string(),
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
  /** Signed, short-lived; null until the clip is ready. */
  videoUrl: z.string().nullable(),
  breakdown: scoreBreakdownSchema.nullable(),
  /** The AI's reason for picking this moment, and what makes its opening work. */
  reasoning: z.string().nullable(),
  hookExplanation: z.string().nullable(),
});
export type ClipDetail = z.infer<typeof clipDetailSchema>;

export const renameRequest = z.object({ title: z.string().trim().min(1, "Give it a name").max(200, "Keep it under 200 characters") });
/** PATCH /clips/:id */
export const clipPatchRequest = z
  .object({ title: z.string().trim().min(1).max(200).optional(), favorite: z.boolean().optional() })
  .refine((v) => v.title !== undefined || v.favorite !== undefined, { message: "Nothing to change" });

/** GET /clips/:id/download — a signed link to save the MP4. */
export const downloadLinkSchema = z.object({ url: z.string(), fileName: z.string(), expiresAt: z.string() });
export type DownloadLink = z.infer<typeof downloadLinkSchema>;

// ── Clip collections (PROJ-006) ────────────────────────────────────────────
/** A named set of clips from any project (the web's ClipCollection). */
export const clipCollectionSchema = z.object({ id: z.string(), name: z.string(), clipCount: z.number().int().nonnegative() });
export type ClipCollection = z.infer<typeof clipCollectionSchema>;
/** GET /collections — newest first, plus how many clips are starred. */
export const collectionsResponse = z.object({ collections: z.array(clipCollectionSchema), favorites: z.number().int().nonnegative() });
export type CollectionsResponse = z.infer<typeof collectionsResponse>;
export const COLLECTION_NAME_MAX = 80;
export const collectionNameRequest = z.object({ name: z.string().trim().min(1, "Give the collection a name").max(COLLECTION_NAME_MAX, `Keep the name under ${COLLECTION_NAME_MAX} characters`) });
/** GET /collections/:id — its clips, newest addition first (up to 500). */
export const collectionDetailSchema = z.object({ id: z.string(), name: z.string(), clips: z.array(clipSchema) });
export type CollectionDetail = z.infer<typeof collectionDetailSchema>;
/** POST (add) or DELETE (remove) /collections/:id/clips. */
export const collectionClipsRequest = z.object({ clipIds: z.array(z.string().min(1).max(100)).min(1).max(100) });

// ── Clip dubbing (TOOL-T1) ─────────────────────────────────────────────────

/** A dub of a clip into another language (ElevenLabs Dubbing, Pro and up). */
export const clipDubSchema = z.object({
  id: z.string(),
  targetLang: z.string(),
  /** dubbing and processing are in flight; ready has a video; failed was refunded. */
  status: z.enum(["dubbing", "processing", "ready", "failed"]),
  /** Signed link to the dubbed clip once it's ready. */
  videoUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type ClipDub = z.infer<typeof clipDubSchema>;

export const clipDubsResponse = z.object({
  dubs: z.array(clipDubSchema),
  /** The languages the server can dub into (29). */
  languages: z.array(z.object({ code: z.string(), label: z.string() })),
  /** AI credits this clip's dub costs (per started minute). */
  creditCost: z.number().int().nonnegative(),
});
export type ClipDubsResponse = z.infer<typeof clipDubsResponse>;

export const startDubRequest = z.object({ targetLang: z.string().min(2).max(10) });

/** The languages the server dubs into (lib/languages.ts DUB_LANGUAGES, pinned by lib/mobile-create-schema.test.ts). */
export const DUB_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: "es", label: "Spanish" }, { code: "fr", label: "French" }, { code: "de", label: "German" },
  { code: "hi", label: "Hindi" }, { code: "pt", label: "Portuguese" }, { code: "it", label: "Italian" },
  { code: "ja", label: "Japanese" }, { code: "ko", label: "Korean" }, { code: "zh", label: "Chinese" },
  { code: "ar", label: "Arabic" }, { code: "ru", label: "Russian" }, { code: "id", label: "Indonesian" },
  { code: "nl", label: "Dutch" }, { code: "tr", label: "Turkish" }, { code: "pl", label: "Polish" },
  { code: "en", label: "English" },
  { code: "fil", label: "Filipino" }, { code: "sv", label: "Swedish" }, { code: "bg", label: "Bulgarian" },
  { code: "ro", label: "Romanian" }, { code: "cs", label: "Czech" }, { code: "el", label: "Greek" },
  { code: "fi", label: "Finnish" }, { code: "hr", label: "Croatian" }, { code: "ms", label: "Malay" },
  { code: "sk", label: "Slovak" }, { code: "da", label: "Danish" }, { code: "ta", label: "Tamil" },
  { code: "uk", label: "Ukrainian" },
];
/** AI credits per started minute of source (AutoClip pricing's dubPerMinute default). */
export const DUB_CREDITS_PER_MINUTE = 20;
export const dubCredits = (sec: number) => Math.max(1, Math.ceil(Math.max(sec, 0) / 60) * DUB_CREDITS_PER_MINUTE);

// ── Clip layout (AUTO-T5) ─────────────────────────────────────────────────
/** The AutoClip layouts a clip can be re-rendered in (create.ts speakerMode). */
export const CLIP_LAYOUTS = [
  { value: "auto", label: "Auto", detail: "Clipiro picks per moment" },
  { value: "single", label: "Single", detail: "Follow one speaker" },
  { value: "split", label: "Split", detail: "Two speakers, top and bottom" },
  { value: "active", label: "Active", detail: "Cut to whoever is talking" },
  { value: "gaming", label: "Facecam + game", detail: "Webcam on top, game below" },
  { value: "gaming_pip", label: "Game + cam", detail: "Game full frame, webcam in a corner" },
  { value: "fit", label: "Full frame", detail: "The whole picture, letterboxed" },
] as const;
export type ClipLayout = (typeof CLIP_LAYOUTS)[number]["value"];
export const clipLayoutRequest = z.object({
  layout: z.enum(["auto", "single", "split", "active", "gaming", "gaming_pip", "fit"]),
});
