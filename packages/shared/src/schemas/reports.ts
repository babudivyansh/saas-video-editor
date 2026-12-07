import { z } from "zod";

// Reporting AI output from the app (SEC-T3, Play's AI-generated content
// policy): every AI result can be reported in at most two taps. Reports land
// in the admin Content review page (/admin/content/review → "Reported").

export const REPORT_TARGET_KINDS = ["asset", "clip", "reply"] as const;
export type ReportTargetKind = (typeof REPORT_TARGET_KINDS)[number];

export const REPORT_REASONS = [
  { value: "sexual", label: "Sexual or nudity" },
  { value: "real_person", label: "Real person without consent" },
  { value: "hateful", label: "Hateful or violent" },
  { value: "copyright", label: "Copyright" },
  { value: "other", label: "Something else" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
const reasonValues = REPORT_REASONS.map((r) => r.value) as [ReportReason, ...ReportReason[]];

/** How many reports one person can send a day. */
export const REPORTS_PER_DAY = 20;

export const contentReportRequest = z.object({
  /** asset = an AI asset or tool result; clip = an AutoClip clip; reply = an Assistant reply. */
  targetKind: z.enum(REPORT_TARGET_KINDS),
  targetId: z.string().trim().min(1).max(100),
  reason: z.enum(reasonValues),
  note: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
});
export type ContentReportRequest = z.infer<typeof contentReportRequest>;

export const contentReportResponse = z.object({ ok: z.literal(true) });
