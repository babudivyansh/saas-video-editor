import { z } from "zod";
import { autoClipSettingsSchema, imageGenerateRequest, sourceLinkSchema, voiceoverRequest } from "./create";

// POST /api/mobile/v1/jobs → { jobId }; GET /jobs/:id → the job. One shape for
// every long-running thing the app starts, read from the database (AutoClip
// runs and exports from their Project, AI tools from their Generation), so a
// job survives a server restart and the app can poll it from anywhere.

export const JOB_TYPES = ["autoclip", "export", "ai-image", "voiceover", "enhance-speech", "vocal-remover", "voice-changer", "background-remover", "face-swap", "subtitle-remover", "editor-ai", "photo-edit", "utility"] as const;
export const jobTypeSchema = z.enum(JOB_TYPES);
export type JobType = z.infer<typeof jobTypeSchema>;

/** Where an AutoClip run's video comes from: a file already in Assets (uploaded via /uploads), or a link. */
export const autoClipJobSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("asset"), assetId: z.string().min(1) }),
  z.object({ kind: z.literal("link"), url: sourceLinkSchema }),
]);

const idempotencyKey = z.string().min(8).max(100).optional();

export const EDITOR_AI_TOOLS = ["dub", "remove-subtitles"] as const;

/**
 * The free utilities (TOOL-T6), on a file in Assets; the result goes back to
 * Assets. Options are the web tools' own (lib/free-utilities.ts).
 */
export const UTILITY_TOOLS = ["video-compressor", "mp3-converter", "audio-balancer"] as const;
export type UtilityTool = (typeof UTILITY_TOOLS)[number];
export const COMPRESS_QUALITIES = ["maximum", "high", "medium", "low", "minimal"] as const;
export const COMPRESS_RESOLUTIONS = ["original", "1080p", "720p", "480p", "360p", "240p"] as const;
export const MP3_QUALITIES = ["minimum", "low", "medium", "high", "maximum"] as const;
export const BALANCE_MODES = ["balance-center", "left-only", "right-only"] as const;

/** The Photo Editor actions the app offers; "erase" (paint a mask) is web-only for now. */
export const PHOTO_EDIT_APP_ACTIONS = ["edit", "expand", "upscale", "remove-bg"] as const;
export type PhotoEditAppAction = (typeof PHOTO_EDIT_APP_ACTIONS)[number];
export const PHOTO_EXPAND_RATIOS = ["1:1", "9:16", "16:9", "4:5", "3:4", "4:3"] as const;
/**
 * Credits per result (lib/models/editModels.ts, pinned by
 * lib/mobile-create-schema.test.ts): Auto edit, expand, upscale 2x / 4x, remove background.
 */
export const PHOTO_EDIT_CREDITS = { edit: 2, expand: 2, upscale2: 1, upscale4: 3, "remove-bg": 1 } as const;
export const photoEditCredits = (action: PhotoEditAppAction, upscaleFactor: 2 | 4 = 2) =>
  action === "upscale" ? (upscaleFactor === 4 ? PHOTO_EDIT_CREDITS.upscale4 : PHOTO_EDIT_CREDITS.upscale2) : PHOTO_EDIT_CREDITS[action];
export type EditorAiTool = (typeof EDITOR_AI_TOOLS)[number];

export const startJobRequest = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("autoclip"),
    source: autoClipJobSource,
    title: z.string().trim().min(1).max(200).optional(),
    settings: autoClipSettingsSchema,
    /** Pay a Clip Minutes shortfall in AI credits (3 minutes = 1 credit), as the web offers. */
    allowCreditOverflow: z.boolean().default(false),
    /** The same key again within an hour answers with the first run instead of starting (and charging) a second. */
    idempotencyKey,
  }),
  /** quality "4k": Pro and up, up to 5 minutes (EDIT-T3). Older apps send none = 1080p. */
  z.object({ type: z.literal("export"), projectId: z.string().min(1), quality: z.enum(["1080p", "4k"]).optional() }),
  imageGenerateRequest.extend({ type: z.literal("ai-image"), idempotencyKey }),
  voiceoverRequest.extend({ type: z.literal("voiceover"), title: z.string().max(100).optional(), idempotencyKey }),
  z.object({ type: z.literal("enhance-speech"), assetId: z.string().min(1), idempotencyKey }),
  z.object({ type: z.literal("vocal-remover"), assetId: z.string().min(1), idempotencyKey }),
  /** A voice recording from Assets, re-spoken in one of the voices (GET /voices ids). */
  z.object({
    type: z.literal("voice-changer"),
    assetId: z.string().min(1),
    voiceId: z.string().min(1),
    removeNoise: z.boolean().default(false),
    speed: z.number().min(0.7).max(1.2).default(1),
    idempotencyKey,
  }),
  z.object({ type: z.literal("background-remover"), assetId: z.string().min(1), idempotencyKey }),
  /** The face from `faceAssetId` put onto the person in `targetAssetId` (both images in Assets). */
  // consent: the person confirmed they have the right to use both faces.
  z.object({ type: z.literal("face-swap"), faceAssetId: z.string().min(1), targetAssetId: z.string().min(1), consent: z.literal(true), idempotencyKey }),
  z.object({ type: z.literal("subtitle-remover"), assetId: z.string().min(1), idempotencyKey }),
  z.object({
    type: z.literal("utility"),
    tool: z.enum(UTILITY_TOOLS),
    assetId: z.string().min(1),
    /** Compressor: COMPRESS_QUALITIES; MP3: MP3_QUALITIES. */
    quality: z.string().max(20).optional(),
    resolution: z.enum(COMPRESS_RESOLUTIONS).optional(),
    mode: z.enum(BALANCE_MODES).optional(),
    idempotencyKey,
  }),
  /**
   * AI Photo Editor (TOOL-T2), the web's photo-edit tool: change a photo by
   * describing it ("edit", the Auto model), grow it to a shape ("expand"),
   * sharpen it ("upscale", Creator and up) or cut it out ("remove-bg").
   */
  z.object({
    type: z.literal("photo-edit"),
    action: z.enum(PHOTO_EDIT_APP_ACTIONS),
    assetId: z.string().min(1),
    prompt: z.string().trim().max(2000).optional(),
    ratio: z.enum(PHOTO_EXPAND_RATIOS).optional(),
    upscaleFactor: z.union([z.literal(2), z.literal(4)]).optional(),
    idempotencyKey,
  }),
  /**
   * The editor's clip tools (EDIT-T2), on the part of a clip that's on the
   * timeline: dub it (Pro; the dubbed voice comes back as audio) or remove
   * burned-in subtitles (Pro; a new video file for the clip).
   */
  z.object({
    type: z.literal("editor-ai"),
    tool: z.enum(EDITOR_AI_TOOLS),
    assetId: z.string().min(1),
    srcIn: z.number().min(0),
    duration: z.number().positive(),
    speed: z.number().min(0.25).max(4).default(1),
    /** Dub only: a language code from the dub languages. */
    targetLang: z.string().min(2).max(10).optional(),
    idempotencyKey,
  }),
]);
export type StartJobRequest = z.input<typeof startJobRequest>;

export const startJobResponse = z.object({ jobId: z.string() });

/**
 * cancelled: stopped by the user, credits refunded. expired: stopped before it
 * finished (a server restart) and refunded. Both are sent only to apps that ask
 * for them (GET /jobs/:id?v=2); older apps see "failed" (JOB-T1).
 */
export const jobStatusSchema = z.enum(["queued", "running", "done", "failed", "cancelled", "expired"]);
export type JobStatus = z.infer<typeof jobStatusSchema>;
/** True once a job won't change again. */
export const jobFinished = (s: JobStatus) => s === "done" || s === "failed" || s === "cancelled" || s === "expired";
export const cancelJobResponse = z.object({ ok: z.literal(true) });

export const jobSchema = z.object({
  id: z.string(),
  type: jobTypeSchema,
  status: jobStatusSchema,
  /** 0–100. */
  progress: z.number().int().min(0).max(100),
  /** AutoClip: finding the moments, then rendering the clips. Null otherwise. */
  stage: z.enum(["analyzing", "rendering"]).nullable().default(null),
  /** Why it failed, in words a user can act on; null otherwise. */
  error: z.string().nullable(),
  createdAt: z.string(),
  /** Set once done. */
  result: z
    .object({
      /** The Asset the output was saved as (AI tools). */
      assetId: z.string().nullable(),
      /** Signed link to the output (AI tools, exports). */
      url: z.string().nullable(),
      /** The project (AutoClip, export). */
      projectId: z.string().nullable(),
      /** AutoClip: clips made. */
      clipCount: z.number().int().nonnegative().nullable(),
      /** Editor clip tools: where the new file starts in the old one (subtitle removal works on just the clip's part). */
      srcInOffset: z.number().nullable().optional(),
      /** Editor dub: the language, in words ("Hindi"). */
      label: z.string().nullable().optional(),
    })
    .nullable(),
});
export type Job = z.infer<typeof jobSchema>;
