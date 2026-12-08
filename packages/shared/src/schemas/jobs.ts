import { z } from "zod";
import { autoClipSettingsSchema, imageGenerateRequest, sourceLinkSchema, voiceoverRequest } from "./create";

// POST /api/mobile/v1/jobs → { jobId }; GET /jobs/:id → the job. One shape for
// every long-running thing the app starts, read from the database (AutoClip
// runs and exports from their Project, AI tools from their Generation), so a
// job survives a server restart and the app can poll it from anywhere.

export const JOB_TYPES = ["autoclip", "export", "ai-image", "voiceover", "enhance-speech", "vocal-remover", "voice-changer", "background-remover", "face-swap", "subtitle-remover", "editor-ai"] as const;
export const jobTypeSchema = z.enum(JOB_TYPES);
export type JobType = z.infer<typeof jobTypeSchema>;

/** Where an AutoClip run's video comes from: a file already in Assets (uploaded via /uploads), or a link. */
export const autoClipJobSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("asset"), assetId: z.string().min(1) }),
  z.object({ kind: z.literal("link"), url: sourceLinkSchema }),
]);

const idempotencyKey = z.string().min(8).max(100).optional();

export const EDITOR_AI_TOOLS = ["dub", "remove-subtitles"] as const;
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
  z.object({ type: z.literal("export"), projectId: z.string().min(1) }),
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
