import { z } from "zod";

// Auto Edit in the app (TOOL-T4): one raw take (up to 3 minutes; 1 on Free)
// becomes a finished, captioned edit, made by the web's Auto Edit
// (lib/auto-edit). It charges Clip Minutes for the take plus AI credits, and
// refunds both if it fails. Until the web launches it (lib/auto-edit/launch.ts),
// only admins can start one: `live` says whether this person can.

export const AUTO_EDIT_PACES = ["calm", "balanced", "fast"] as const;
export const AUTO_EDIT_FORMATS = ["short", "long"] as const;
/** The layer switches the app shows; the rest stay on (the web's defaults). */
export const AUTO_EDIT_APP_LAYERS = ["captions", "music", "broll", "graphics", "sfx", "colour"] as const;

export const autoEditInfoSchema = z.object({
  /** False until Auto Edit launches (admins: always true). */
  live: z.boolean(),
  // extraCredits: a style's own paid model on top of the edit (Behind the Head's cut-out); absent on older servers.
  templates: z.array(z.object({ id: z.string(), label: z.string(), description: z.string(), extraCredits: z.number().optional() })),
  defaultTemplateId: z.string(),
  /** AI credits per edit, on top of the Clip Minutes for the take. */
  credits: z.number().int().nonnegative(),
  maxSec: z.number().positive(),
  freeMaxSec: z.number().positive(),
});
export type AutoEditInfo = z.infer<typeof autoEditInfoSchema>;

export const autoEditStartRequest = z.object({
  assetId: z.string().min(1),
  /** A template id, or "auto" to let the AI pick after it has listened. */
  templateId: z.string().min(1).max(60),
  pace: z.enum(AUTO_EDIT_PACES).default("balanced"),
  /** short = 9:16, long = 16:9. */
  format: z.enum(AUTO_EDIT_FORMATS).default("short"),
  layers: z.partialRecord(z.enum(AUTO_EDIT_APP_LAYERS), z.boolean()).default({}),
  instructions: z.string().trim().max(500, "Keep the notes under 500 characters").default(""),
  /** Same key again within an hour answers with the first edit instead of charging twice. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});
export type AutoEditStartRequest = z.input<typeof autoEditStartRequest>;

export const autoEditStartResponse = z.object({ projectId: z.string() });

export const autoEditStatusSchema = z.object({
  projectId: z.string(),
  title: z.string(),
  status: z.enum(["processing", "completed", "failed"]),
  progress: z.number().int().min(0).max(100),
  /** transcribing, planning, … done (lib/auto-edit/run.ts progressStage). */
  stage: z.string(),
  failureReason: z.string().nullable(),
  /** Signed link to the finished edit. */
  videoUrl: z.string().nullable(),
  /** A quick draft while the full-quality render finishes. */
  draftUrl: z.string().nullable(),
});
export type AutoEditStatus = z.infer<typeof autoEditStatusSchema>;

/** Clip Minutes a take costs (the web's billableSourceMinutes: whole minutes, at least 1). */
export const autoEditMinutes = (sec: number) => Math.max(1, Math.ceil(sec / 60));
