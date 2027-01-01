// Zod schemas for every mutating admin route + shared list-query params.
// Bounds are deliberately generous but finite — they exist to stop typos
// (commissionRate 2 instead of 0.2) from becoming financial incidents, not to
// encode business policy. All object schemas are strict: unknown keys are a
// client bug we want surfaced, not silently dropped.

import { ROLLOUT_STAGES } from "@/lib/video-studio/stages";
import { z } from "zod";
import { FEATURE_USED_VALUES, REVIEW_RATING_MAX, REVIEW_RATING_MIN, REVIEW_TITLE_MAX, REVIEW_BODY_MIN, REVIEW_BODY_MAX } from "@/lib/reviews/constants";

const credits = z.number().int().min(0).max(1_000_000);
const paise = z.number().int().min(0).max(10_000_000);

// ── Users ─────────────────────────────────────────────────────────────────────
// NOTE: no `credits` field. User.credits is a denormalized total of the three
// bucket columns that lib/credits.ts recomputes on every spend, so setting it
// to an absolute value here produced a balance the user could see but never
// spend, with no CreditTransaction row behind it. Balance corrections go
// through POST /api/admin/users/[id]/credits (delta + mandatory reason +
// rate limit), which is bucket- and ledger-aware.
/**
 * A subscription end date, accepting either a full timestamp or the
 * `YYYY-MM-DD` the admin date input produces.
 *
 * A bare `z.coerce.date()` parses "2026-10-03" as midnight **UTC**, which is
 * 05:30 the same morning in IST — so an admin setting today's date created a
 * subscription that had already expired, and the user's dashboard showed Free
 * immediately. A date-only value means "through the end of that day", so it is
 * pushed to 23:59:59.999 UTC, which is past midnight everywhere from UTC-11 to
 * UTC+14 on the intended date.
 */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const subscriptionEndsAtSchema = z
  .union([z.string(), z.date()])
  .nullable()
  .optional()
  .transform((v, ctx) => {
    if (v === null || v === undefined) return v;
    if (v instanceof Date) return v;
    if (DATE_ONLY.test(v)) return new Date(`${v}T23:59:59.999Z`);
    const parsed = new Date(v);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({ code: "custom", message: "Invalid date" });
      return z.NEVER;
    }
    return parsed;
  });

export const userPatchSchema = z
  .object({
    monthlyCredits: credits.optional(),
    role: z.enum(["USER", "ADMIN"]).optional(),
    planId: z.string().min(1).nullable().optional(),
    subscriptionEndsAt: subscriptionEndsAtSchema,
    name: z.string().max(100).optional(),
    email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
    // Required only when granting ADMIN — mints a second full admin, so it
    // gets the same explicit-confirm gate as the other high-blast-radius
    // actions below, not just an enum-validated dropdown value.
    confirm: z.literal(true).optional(),
    // The granting admin's own authenticator (or recovery) code, also required
    // when granting ADMIN: elevation can be hours old, and a new admin is the
    // one change that hands an attacker a durable foothold.
    totp: z.string().trim().min(6).max(11).optional(),
    // Audit-trail only, never persisted on the User row (stripped before the
    // Prisma write). Required for a plan change — see the refine below.
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .refine((v) => !("planId" in v) || (v.reason?.length ?? 0) >= 3, {
    message: "A reason is required when changing a user's plan",
    path: ["reason"],
  })
  .refine((v) => v.role !== "ADMIN" || v.confirm === true, {
    message: "confirm is required when granting the ADMIN role",
    path: ["confirm"],
  })
  .refine((v) => v.role !== "ADMIN" || Boolean(v.totp), {
    message: "Your authenticator code is required when granting the ADMIN role",
    path: ["totp"],
  });

// ── Plans ─────────────────────────────────────────────────────────────────────
const planFields = {
  slug: z.string().trim().regex(/^[a-z0-9-]+$/, "lowercase letters, digits and dashes only").min(1).max(64),
  name: z.string().trim().min(1).max(100),
  priceInPaise: paise,
  credits,
  currency: z.literal("INR"),
  features: z.array(z.string().max(200)).max(20),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000),
  kind: z.enum(["pack", "subscription", "addon", "minute_pack"]),
  intervalMonths: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]).nullable(),
  monthlyCredits: credits.nullable(),
  // Clip Minutes (2026-09-26): a subscription's monthly minutes, and what a
  // one-time minute_pack grants.
  monthlyMinutes: z.number().int().min(0).max(1_000_000).nullable(),
  minutes: z.number().int().min(0).max(1_000_000),
  tier: z.enum(["creator", "pro", "studio"]).nullable(),
};
export const planCreateSchema = z
  .object({
    slug: planFields.slug,
    name: planFields.name,
    priceInPaise: planFields.priceInPaise,
    credits: planFields.credits,
    currency: planFields.currency.optional(),
    features: planFields.features.optional(),
    active: planFields.active.optional(),
    sortOrder: planFields.sortOrder.optional(),
    kind: planFields.kind.optional(),
    intervalMonths: planFields.intervalMonths.optional(),
    monthlyCredits: planFields.monthlyCredits.optional(),
    monthlyMinutes: planFields.monthlyMinutes.optional(),
    minutes: planFields.minutes.optional(),
    tier: planFields.tier.optional(),
  })
  .strict();
export const planPatchSchema = z
  .object({
    name: planFields.name.optional(),
    priceInPaise: planFields.priceInPaise.optional(),
    credits: planFields.credits.optional(),
    currency: planFields.currency.optional(),
    features: planFields.features.optional(),
    active: planFields.active.optional(),
    sortOrder: planFields.sortOrder.optional(),
    kind: planFields.kind.optional(),
    intervalMonths: planFields.intervalMonths.optional(),
    monthlyCredits: planFields.monthlyCredits.optional(),
    monthlyMinutes: planFields.monthlyMinutes.optional(),
    minutes: planFields.minutes.optional(),
    tier: planFields.tier.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

// POST /api/admin/plans/[id]/sync-razorpay — provisions (or re-mints, with
// force) the immutable Razorpay Plan a subscription row bills against.
export const planSyncSchema = z
  .object({
    currencies: z.array(z.enum(["INR", "USD"])).min(1).max(2).optional(),
    force: z.boolean().optional(),
  })
  .strict();

/**
 * Cross-field rules a Plan row has to satisfy to actually work. Nothing enforced
 * these before, so /admin/pricing could save a subscription with no tier — which
 * renders nowhere on /pricing and grants no entitlement, because getUserTier
 * resolves a tier-less plan to "free" — or with a credits total that disagrees
 * with monthlyCredits x intervalMonths, which is what the purchase receipt and
 * the admin plan-assign grant both read.
 *
 * Returns an error message, or null when the shape is valid. Used on create
 * (against the body) and on update (against the MERGED row), since a PATCH is
 * partial and can't be judged on its own.
 */
export interface PlanShape {
  kind: string;
  intervalMonths?: number | null;
  monthlyCredits?: number | null;
  credits: number;
  tier?: string | null;
  monthlyMinutes?: number | null;
  minutes?: number | null;
}

export function validatePlanShape(p: PlanShape): string | null {
  if (p.kind === "subscription") {
    if (!p.tier) {
      return "A subscription plan needs a tier — without one it never appears on /pricing and grants no entitlements.";
    }
    if (!p.intervalMonths) return "A subscription plan needs an interval in months.";
    if (!p.monthlyCredits) return "A subscription plan needs a monthly credit allowance.";
    const expected = p.monthlyCredits * p.intervalMonths;
    if (p.credits !== expected) {
      return `Total credits should equal monthly credits x interval (${p.monthlyCredits} x ${p.intervalMonths} = ${expected}), but this plan says ${p.credits}.`;
    }
    return null;
  }
  // Packs and add-ons are one-time grants: a tier or a monthly allowance on
  // one is dead data that the tier gate and the refill cron both ignore.
  if (p.tier) return "Only subscription plans carry a tier.";
  if (p.intervalMonths || p.monthlyCredits || p.monthlyMinutes) {
    return "Only subscription plans have an interval or a monthly allowance.";
  }
  // A minute pack grants minutes and nothing else; fulfilment reads only
  // Plan.minutes for it, so credits on one would be silently never granted.
  if (p.kind === "minute_pack") {
    if (!p.minutes || p.minutes <= 0) return "A Clip Minutes pack needs a number of minutes.";
    if (p.credits !== 0) return "A Clip Minutes pack grants minutes only — set credits to 0.";
    return null;
  }
  if (p.minutes) return "Only Clip Minutes packs grant one-time minutes.";
  return null;
}

// ── Coupons ───────────────────────────────────────────────────────────────────
const couponFields = {
  code: z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z0-9_-]{3,32}$/, "3–32 chars (A–Z, 0–9, - or _)")),
  description: z.string().max(500).nullable(),
  discountType: z.enum(["percent", "fixed"]),
  discountValue: z.number().int().min(1).max(10_000_000),
  appliesTo: z.enum(["all", "subscription", "pack"]),
  planSlugs: z.array(z.string().max(64)).max(50),
  minAmountInPaise: paise,
  maxRedemptions: z.number().int().min(1).max(1_000_000).nullable(),
  perUserLimit: z.number().int().min(1).max(100),
  firstPurchaseOnly: z.boolean(),
  featured: z.boolean(),
  active: z.boolean(),
  expiresAt: z.coerce.date().nullable(),
};
const percentCeiling = (v: { discountType?: string; discountValue?: number }, ctx: z.RefinementCtx) => {
  if (v.discountType === "percent" && v.discountValue !== undefined && v.discountValue > 100) {
    ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Percentage discount can't exceed 100" });
  }
};
export const couponCreateSchema = z
  .object({
    code: couponFields.code,
    description: couponFields.description.optional(),
    discountType: couponFields.discountType.optional(),
    discountValue: couponFields.discountValue,
    appliesTo: couponFields.appliesTo.optional(),
    planSlugs: couponFields.planSlugs.optional(),
    minAmountInPaise: couponFields.minAmountInPaise.optional(),
    maxRedemptions: couponFields.maxRedemptions.optional(),
    perUserLimit: couponFields.perUserLimit.optional(),
    firstPurchaseOnly: couponFields.firstPurchaseOnly.optional(),
    featured: couponFields.featured.optional(),
    active: couponFields.active.optional(),
    expiresAt: couponFields.expiresAt.optional(),
  })
  .strict()
  .superRefine((v, ctx) => percentCeiling({ discountType: v.discountType ?? "percent", discountValue: v.discountValue }, ctx));
export const couponPatchSchema = z
  .object({
    description: couponFields.description.optional(),
    discountType: couponFields.discountType.optional(),
    discountValue: couponFields.discountValue.optional(),
    appliesTo: couponFields.appliesTo.optional(),
    planSlugs: couponFields.planSlugs.optional(),
    minAmountInPaise: couponFields.minAmountInPaise.optional(),
    maxRedemptions: couponFields.maxRedemptions.optional(),
    perUserLimit: couponFields.perUserLimit.optional(),
    firstPurchaseOnly: couponFields.firstPurchaseOnly.optional(),
    featured: couponFields.featured.optional(),
    active: couponFields.active.optional(),
    expiresAt: couponFields.expiresAt.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .superRefine(percentCeiling); // percent-vs-current-type edge stays route-side (needs a DB read)

// ── Tools / AutoClip pricing ──────────────────────────────────────────────────
export const toolPatchSchema = z
  .object({
    slug: z.string().min(1).max(64),
    enabled: z.boolean().optional(),
    creditCost: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .refine((v) => v.enabled !== undefined || v.creditCost !== undefined, { message: "Nothing to update" });

// Floors match AUTOCLIP_PRICE_FLOORS in lib/autoclip-pricing.ts: a run and a
// dub may not be priced at zero (that is every run free, not a promotion).
export const autoclipPricingSchema = z
  .object({
    perClip: z.number().int().min(1).max(10_000).optional(),
    perTwoMinutes: z.number().int().min(1).max(10_000).optional(),
    analysisPerHalfHour: z.number().int().min(0).max(10_000).optional(),
    rerender: z.number().int().min(0).max(10_000).optional(),
    dubPerMinute: z.number().int().min(1).max(10_000).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const autoclipCalibrationSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

// ── Currency (FX rate + USD price book) ──────────────────────────────────────
// PATCH /api/admin/currency. A null price-book entry clears the override for
// that slug, dropping it back to the FX conversion.
export const currencyConfigSchema = z
  .object({
    // Bounded to catch a fat-fingered rate before it reprices every pack:
    // 88 is the shipped default, so this spans roughly half to double it.
    inrPerUsd: z.number().min(40).max(200).optional(),
    priceBook: z
      .record(z.string().max(64), z.number().int().min(0).max(10_000_000).nullable())
      .optional(),
  })
  .strict()
  .refine((v) => v.inrPerUsd !== undefined || v.priceBook !== undefined, { message: "Nothing to update" });

// ── Subscriptions ─────────────────────────────────────────────────────────────
export const extendSchema = z
  .object({
    userId: z.string().min(1),
    months: z.number().int().min(1).max(24).optional(),
    expire: z.boolean().optional(),
  })
  .strict();

export const refillSchema = z
  .object({
    userId: z.string().min(1),
    force: z.boolean().optional(),
  })
  .strict();

// ── Affiliates / commissions / payouts ───────────────────────────────────────
export const affiliatePatchSchema = z
  .object({
    status: z.enum(["active", "suspended", "banned"]).optional(),
    commissionRate: z.number().min(0).max(0.5).optional(),
    // Creator partner programme (lib/creator-program.ts).
    isCreatorPartner: z.boolean().optional(),
    creatorHandle: z.string().trim().max(60).nullable().optional(),
    // Audit-trail only (mirrors commissionActionSchema's reason below) — never
    // persisted on the Affiliate row itself, stripped before the Prisma write.
    reason: z.string().max(500).optional(),
  })
  .strict()
  .refine(
    (v) => v.status !== undefined || v.commissionRate !== undefined || v.isCreatorPartner !== undefined || v.creatorHandle !== undefined,
    { message: "Nothing to update" },
  );

// Admin → Affiliates → Creators: the creator programme settings
// (lib/creator-program.ts normalizes; this only rejects nonsense loudly).
export const creatorProgramSchema = z
  .object({
    enabled: z.boolean(),
    discountPct: z.number().int().min(1).max(50),
    razorpayOfferId: z
      .string()
      .trim()
      .regex(/^offer_[A-Za-z0-9]{14}$/, "Must look like offer_XXXXXXXXXXXXXX")
      .nullable(),
    goal: z.number().int().min(1).max(1000),
    qualifyingTiers: z.array(z.enum(["creator", "pro", "studio"])).min(1),
  })
  .strict();

export const commissionActionSchema = z
  .object({
    action: z.enum(["release", "reject"]),
    reason: z.string().max(500).optional(),
  })
  .strict();

export const payoutSchema = z
  .object({
    payoutRef: z.string().trim().min(1).max(100),
  })
  .strict();

// ── List queries ──────────────────────────────────────────────────────────────
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  status: z.string().max(32).optional(),
});

// Affiliate list only — adds free-text search without changing the shared
// pageQuerySchema's contract for the other routes that reuse it unchanged.
export const affiliateQuerySchema = pageQuerySchema.extend({
  search: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(200).optional()),
});

// Subscriptions list — same free-text-search extension (email/name), added
// so the page can filter like Users' otherwise-identical table already did.
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);
export const subscriptionsQuerySchema = pageQuerySchema.extend({
  search: z.preprocess(blankToUndefined, z.string().max(200).optional()),
  // "subscribers" = accounts with a plan or trial running now; "trials" = every trial ever started.
  view: z.preprocess(blankToUndefined, z.enum(["subscribers", "trials"]).default("subscribers")),
  // Subscribers view: one running billing status (lib/billing/billing-status-labels.ts).
  status: z.preprocess(blankToUndefined, z.enum(["paid", "paid_cancelling", "payment_failed", "trial", "trial_cancelled"]).optional()),
  // Trials view: one outcome.
  outcome: z.preprocess(
    blankToUndefined,
    z.enum(["active", "converted", "cancelled_in_app", "mandate_revoked", "payment_failed", "ended"]).optional(),
  ),
});

export const adminNotesSchema = z
  .object({ adminNotes: z.string().max(5000).nullable() })
  .strict();

export const moderateUserSchema = z
  .object({
    action: z.enum(["suspend", "unsuspend", "revoke_sessions"]),
    reason: z.string().max(500).optional(),
    // Required for the two actions that cut a live user off (suspend already
    // has a client confirm-flip; revoke_sessions previously had none at all).
    // Not required for "unsuspend" — that action is restorative, not destructive.
    confirm: z.literal(true).optional(),
  })
  .strict()
  .refine((v) => v.action === "unsuspend" || v.confirm === true, {
    message: "confirm is required for this action",
    path: ["confirm"],
  });

export const refundSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
    clawbackCredits: z.boolean().default(true),
  })
  .strict();

export const creditAdjustSchema = z
  .object({
    delta: z.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0, { message: "delta cannot be zero" }),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const voiceOverrideSchema = z
  .object({
    slug: z.string().min(1).max(80),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
    clear: z.boolean().optional(), // drop this voice's override entirely
  })
  .strict()
  .refine((v) => v.clear || v.active !== undefined || v.sortOrder !== undefined, { message: "Nothing to update" });

export const modelOverrideSchema = z
  .object({
    modelId: z.string().min(1).max(64),
    enabled: z.boolean().optional(),
    creditCost: z.number().min(0).max(10_000).nullable().optional(), // image: flat · video: per second
    clear: z.boolean().optional(), // remove the override entirely
  })
  .strict()
  .refine((v) => v.clear || v.enabled !== undefined || v.creditCost !== undefined, { message: "Nothing to update" });

export const videoStudioConfigSchema = z
  .object({
    stage: z.enum(ROLLOUT_STAGES).optional(),
    dailyCapUsd: z.number().min(0).max(5000).optional(),
    /** End a pause early, once the provider's balance is topped up. */
    resume: z.literal(true).optional(),
  })
  .strict();

// POST /api/admin/ops/queues/[name] — one queue action (lib/admin/queues.ts).
// `confirmPhrase` must be the queue name for the destructive ones
// (DESTRUCTIVE_QUEUE_ACTIONS), checked in the route.
export const queueActionSchema = z
  .object({
    action: z.enum(["retry", "remove", "retry-all-failed", "clean-failed", "clean-completed", "pause", "resume", "drain-waiting"]),
    jobId: z.string().min(1).max(200).optional(),
    confirmPhrase: z.string().max(200).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const queueJobsQuerySchema = z.object({
  state: z.enum(["waiting", "active", "delayed", "failed", "completed"]).default("failed"),
});

export const opsFlagsSchema = z
  .object({
    flag: z.object({ name: z.string().regex(/^[\w.-]{1,64}$/), value: z.boolean().nullable() }).strict().optional(),
    // confirm required in both directions — flipping maintenance ON blocks
    // all non-admin traffic site-wide, and flipping it OFF mid-incident with
    // one accidental click is just as consequential.
    maintenance: z.object({ on: z.boolean(), message: z.string().max(300).optional(), confirm: z.literal(true) }).strict().optional(),
  })
  .strict()
  .refine((v) => v.flag !== undefined || v.maintenance !== undefined, { message: "Nothing to update" });

// PATCH /api/admin/ops/feature-maintenance — one feature in/out of maintenance.
export const featureMaintenancePatchSchema = z
  .object({ feature: z.string().regex(/^[a-z0-9-]{1,64}$/), on: z.boolean() })
  .strict();

// POST /api/admin/ops/sessions — revokes every non-admin session platform-wide.
// The UI already gates this behind a confirm-flip; this makes that
// confirmation a server-enforced requirement, not just a UI courtesy.
export const opsSessionsRevokeSchema = z.object({ confirm: z.literal(true) }).strict();

// Empty-string query params (cleared filter inputs) are treated as absent.
const blankAsUndefined = (v: unknown) => (v === "" ? undefined : v);
// (The Audit Log's filters live in lib/admin/audit-query.ts — auditFiltersSchema.)

export const metricsQuerySchema = z.object({
  section: z.enum([
    "kpis", "revenue", "ai", "social", "infra", "growth", "overview", "top", "activity",
    // Keep in sync with MetricsSection in lib/admin/metrics.ts — the two lists
    // are separate and a section missing from either one silently 400s or
    // never renders.
    "lifecycle", "credits", "minutes", "pipeline", "acquisition",
  ]),
  range: z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)])).default(30),
  compare: z.coerce.boolean().default(false),
});

// ── Reviews ───────────────────────────────────────────────────────────────────
export const reviewListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  status: z.preprocess(blankAsUndefined, z.enum(["pending", "published", "rejected", "hidden"]).optional()),
  rating: z.preprocess(blankAsUndefined, z.coerce.number().int().min(REVIEW_RATING_MIN).max(REVIEW_RATING_MAX).optional()),
  feature: z.preprocess(blankAsUndefined, z.enum(FEATURE_USED_VALUES).optional()),
  search: z.preprocess(blankAsUndefined, z.string().max(200).optional()),
  spamMin: z.preprocess(blankAsUndefined, z.coerce.number().int().min(0).max(100).optional()),
  reported: z.preprocess(blankAsUndefined, z.coerce.boolean().optional()),
});

export const reviewModerateSchema = z
  .object({
    action: z.enum(["approve", "reject", "hide", "unhide", "pin", "unpin"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => v.action !== "reject" || !!v.reason, { message: "A reason is required to reject a review" });

export const reviewAdminPatchSchema = z
  .object({
    rating: z.number().int().min(REVIEW_RATING_MIN).max(REVIEW_RATING_MAX).optional(),
    title: z.string().trim().max(REVIEW_TITLE_MAX).nullable().optional(),
    body: z.string().trim().min(REVIEW_BODY_MIN).max(REVIEW_BODY_MAX).optional(),
    featureUsed: z.enum(FEATURE_USED_VALUES).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const reviewSettingsPatchSchema = z
  .object({
    minAccountAgeHours: z.number().int().min(0).max(24 * 30).optional(),
    requireProductUsage: z.boolean().optional(),
    spamScoreAutoHideThreshold: z.number().int().min(0).max(100).optional(),
    autoHideReportThreshold: z.number().int().min(1).max(100).optional(),
    promptThrottleDays: z.number().int().min(1).max(365).optional(),
    promptMaxLifetime: z.number().int().min(1).max(20).optional(),
    autoclipsMilestoneThreshold: z.number().int().min(1).max(500).optional(),
    toolGenerationMilestoneThreshold: z.number().int().min(1).max(500).optional(),
    emailDrip1DelayHours: z.number().int().min(1).max(24 * 30).optional(),
    emailDrip2DelayDays: z.number().int().min(1).max(60).optional(),
    emailDrip3DelayDays: z.number().int().min(1).max(60).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

// ── Feature announcements ────────────────────────────────────────────────────
// audience mirrors the two NotificationCategory columns this system finally
// gives a producer to (lib/notifications.ts) — kept as a plain string enum
// here rather than importing NotificationCategory, same reasoning as
// lib/email/templates/registry.ts's own duplicated union (that module can't
// pull in prisma/env, and this schemas file is a fine place to just repeat
// two literals rather than share a type across that boundary).
const announcementAudience = z.enum(["featureReleases", "newsletter"]);
const announcementFields = {
  title: z.string().trim().min(1).max(150),
  body: z.string().trim().min(1).max(4000),
  ctaLabel: z.string().trim().max(40).nullable(),
  ctaUrl: z.string().trim().url().max(500).nullable(),
  audience: announcementAudience,
};
const ctaConsistency = (v: { ctaLabel?: string | null; ctaUrl?: string | null }, ctx: z.RefinementCtx) => {
  if ((v.ctaLabel && !v.ctaUrl) || (!v.ctaLabel && v.ctaUrl)) {
    ctx.addIssue({ code: "custom", path: ["ctaUrl"], message: "ctaLabel and ctaUrl must be set together, or both left out" });
  }
};
export const announcementCreateSchema = z
  .object({
    title: announcementFields.title,
    body: announcementFields.body,
    ctaLabel: announcementFields.ctaLabel.optional(),
    ctaUrl: announcementFields.ctaUrl.optional(),
    audience: announcementFields.audience,
  })
  .strict()
  .superRefine(ctaConsistency);
export const announcementPatchSchema = z
  .object({
    title: announcementFields.title.optional(),
    body: announcementFields.body.optional(),
    ctaLabel: announcementFields.ctaLabel.optional(),
    ctaUrl: announcementFields.ctaUrl.optional(),
    audience: announcementFields.audience.optional(),
    publish: z.literal(true).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" })
  .superRefine(ctaConsistency);

// POST /api/admin/ops/cron/run — run one scheduled job now. `path` must be an
// exact CRON_SCHEDULE entry (checked in the route); `confirmPhrase` must equal
// the job id for a danger-tier job (lib/cron-catalog.ts).
export const cronRunSchema = z
  .object({
    path: z.string().min(1).max(200),
    confirmPhrase: z.string().max(200).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

// POST /api/admin/ops/cron/pause — pause or resume one scheduled job.
export const cronPauseSchema = z
  .object({
    path: z.string().min(1).max(200),
    paused: z.boolean(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

// POST /api/admin/users/[id]/actions — every per-account control that isn't
// already its own route. `confirmPhrase` must be the target's email for the
// ones marked (route-checked); `reason` is required where noted and audited.
const actionReason = z.string().trim().min(3, "Give a reason (it goes in the audit log)").max(500);
export const userActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reset_2fa"), confirmPhrase: z.string().max(320), reason: actionReason }).strict(),
  z.object({ action: z.literal("mark_email_verified"), reason: actionReason }).strict(),
  z.object({ action: z.literal("resend_verification") }).strict(),
  z.object({ action: z.literal("send_password_reset") }).strict(),
  z.object({ action: z.literal("revoke_session"), sessionId: z.string().min(1).max(100) }).strict(),
  z.object({ action: z.literal("cancel_subscription"), confirmPhrase: z.string().max(320), reason: actionReason }).strict(),
  z.object({ action: z.literal("hard_delete"), confirmPhrase: z.string().max(320), reason: actionReason }).strict(),
]);

// POST /api/admin/users/bulk — the same action on many accounts at once.
// confirmPhrase must be "<n> users" (route-checked).
export const userBulkSchema = z
  .object({
    ids: z.array(z.string().min(1).max(100)).min(1).max(200),
    action: z.enum(["suspend", "unsuspend", "revoke_sessions"]),
    confirmPhrase: z.string().max(50),
    reason: actionReason,
  })
  .strict();

// GET/POST /api/admin/content — browse and delete projects / assets.
export const contentQuerySchema = z.object({
  kind: z.enum(["project", "asset"]).default("project"),
  userId: z.preprocess(blankAsUndefined, z.string().max(100).optional()),
  search: z.preprocess(blankAsUndefined, z.string().max(200).optional()),
  filter: z.preprocess(blankAsUndefined, z.enum(["all", "flagged", "archived"]).optional()),
  cursor: z.preprocess(blankAsUndefined, z.string().max(100).optional()),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const contentDeleteSchema = z
  .object({
    kind: z.enum(["project", "asset"]),
    ids: z.array(z.string().min(1).max(100)).min(1).max(200),
    userId: z.string().max(100).optional(),
    confirmPhrase: z.literal("DELETE"),
    reason: actionReason,
  })
  .strict();

// DELETE /api/admin/users/[id] — hard delete, typed email required.
export const userDeleteSchema = z.object({ confirmPhrase: z.string().max(320), reason: actionReason.optional() }).strict();

// POST /api/admin/storage/cleanup — run a storage sweep, or preview it.
// A real run needs confirmPhrase = the job name (route-checked) + a reason.
export const storageCleanupSchema = z
  .object({
    job: z.enum(["orphans", "retention"]),
    dryRun: z.boolean(),
    confirmPhrase: z.string().max(50).optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

// POST /api/admin/content/moderate — resolve one flagged library asset.
export const assetModerateSchema = z
  .object({
    assetId: z.string().min(1).max(100),
    action: z.enum(["approve", "remove"]),
    reason: actionReason,
  })
  .strict();

// /api/admin/content/review — the watch-and-approve queue for every user video.
export const reviewQueueSchema = z.object({
  kind: z.enum(["asset", "clip", "reply"]).default("asset"),
  filter: z.enum(["flagged", "pending", "reviewed", "reported"]).default("pending"),
  cursor: z.preprocess(blankAsUndefined, z.string().max(100).optional()),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});
export const reviewMediaSchema = z.object({
  kind: z.enum(["asset", "clip"]),
  id: z.string().min(1).max(100),
});
// Approve is one click (it only marks the item watched, and is audited);
// removal deletes the user's file, so it needs a reason.
export const reviewActionSchema = z.discriminatedUnion("action", [
  z.object({ kind: z.enum(["asset", "clip", "reply"]), id: z.string().min(1).max(100), action: z.literal("approve"), reason: z.string().trim().max(500).optional() }).strict(),
  z.object({ kind: z.enum(["asset", "clip", "reply"]), id: z.string().min(1).max(100), action: z.literal("remove"), reason: actionReason }).strict(),
]);

const alertEmail = z.string().trim().email("Enter a valid email address").max(200);
export const signupAlertsSchema = z
  .object({
    signupMode: z.enum(["off", "instant", "daily"]),
    moneyAlerts: z.boolean(),
    recipients: z.array(alertEmail).max(20),
    mutedAdmins: z.array(alertEmail).max(50),
  })
  .strict();

// -- Admin -> Email (lib/email/router) ----------------------------------------
const emailProviderName = z.enum(["brevo", "ses", "resend"]);
const optionalLimit = z.number().int().min(0).max(10_000_000).nullable();

export const emailProviderPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    dailyLimit: optionalLimit.optional(),
    monthlyLimit: optionalLimit.optional(),
    /** Put a SUSPENDED provider back into rotation - only after resolving it with the provider. */
    clearSuspension: z.literal(true).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => !v.clearSuspension || (v.reason ?? "").length >= 5, {
    message: "Say how the suspension was resolved",
    path: ["reason"],
  });

export const emailSettingsPatchSchema = z
  .object({
    priority: z.array(emailProviderName).length(3).refine((a) => new Set(a).size === 3, "Each provider once").optional(),
    pauseNoncritical: z.boolean().optional(),
  })
  .strict();

export const emailOverviewQuerySchema = z.object({
  range: z.enum(["today", "7d", "30d", "custom"]).default("7d"),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
});

export const emailMessagesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(["pending", "sending", "accepted", "delivered", "deferred", "bounced", "complained", "failed", "suppressed", "unknown"]).optional(),
  provider: emailProviderName.optional(),
  templateId: z.string().trim().max(80).optional(),
  priority: z.enum(["critical", "high", "normal"]).optional(),
  range: z.enum(["today", "7d", "30d", "custom", "all"]).default("7d"),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  sort: z.enum(["createdAt", "-createdAt"]).default("-createdAt"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
