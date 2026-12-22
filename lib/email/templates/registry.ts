// The registry is the spine of the email system.
//
// The preview page, the XSS test, and (from Phase 1) the opt-out gate and
// List-Unsubscribe headers all read from here, so an email cannot exist without
// declaring which notification category it belongs to. That is the enforcement
// that stops marketing mail shipping without an unsubscribe route.
//
// Deliberately does NOT import NotificationCategory from lib/notifications: that
// module pulls in prisma, which pulls in lib/env, which would drag the whole
// environment into template tests and the preview. The union is duplicated and
// pinned by a type-level assertion in registry.test.ts instead.

import type { EmailDocument } from "../layout";
import * as auth from "./auth";
import * as billing from "./billing";
import * as credits from "./credits";
import * as generations from "./generations";
import * as lifecycle from "./lifecycle";
import * as affiliate from "./affiliate";
import * as reviews from "./reviews";
import * as social from "./social";
import * as admin from "./admin";
import * as newsletter from "./newsletter";
import * as announcements from "./announcements";
import * as campaigns from "./campaign";

export type NotificationCategory =
  | "usageAlerts"
  | "creditAlerts"
  | "productUpdates"
  | "weeklySummary"
  | "featureReleases"
  | "marketingEmails"
  | "newsletter"
  | "reviewPrompts";

/** "transactional" means: always sends, no unsubscribe link, no opt-out check. */
export type EmailCategory = NotificationCategory | "transactional";

export type EmailGroup =
  | "auth"
  | "billing"
  | "credits"
  | "generations"
  | "lifecycle"
  | "affiliate"
  | "reviews"
  | "social"
  | "admin"
  | "newsletter"
  | "announcements";

export interface TemplateEntry<P = Record<string, unknown>> {
  id: string;
  title: string;
  group: EmailGroup;
  category: EmailCategory;
  /** What causes this to be sent — shown in the preview so reviewers have context. */
  trigger: string;
  build: (props: P) => EmailDocument;
  /** "default" plus any edge cases worth eyeballing. */
  samples: Record<string, P>;
}

// Fixed dates so previews and snapshots are stable run to run.
const D = (iso: string) => new Date(iso);
const SOON = D("2026-08-19T00:00:00Z");

function entry<P>(e: TemplateEntry<P>): TemplateEntry<never> {
  return e as unknown as TemplateEntry<never>;
}

export const EMAIL_REGISTRY: Record<string, TemplateEntry<never>> = {
  // ── Auth & security ───────────────────────────────────────────────────────
  otp: entry({
    id: "otp",
    title: "Verification code (OTP)",
    group: "auth",
    category: "transactional",
    trigger: "Login OTP, and admin step-up elevation",
    build: auth.otp,
    samples: { default: { otp: "483920" } },
  }),
  "password-reset": entry({
    id: "password-reset",
    title: "Password reset",
    group: "auth",
    category: "transactional",
    trigger: "Forgot-password request",
    build: auth.passwordReset,
    samples: {
      default: { name: "Divyansh", resetLink: "https://clipiro.com/reset-password?t=abc123" },
      "no name": { name: "", resetLink: "https://clipiro.com/reset-password?t=abc123" },
    },
  }),
  "verify-email": entry({
    id: "verify-email",
    title: "Verify email address",
    group: "auth",
    category: "transactional",
    trigger: "User requests a verification link",
    build: auth.verifyEmail,
    samples: { default: { name: "Divyansh", verifyLink: "https://clipiro.com/verify-email?t=abc123" } },
  }),
  "change-email-confirm": entry({
    id: "change-email-confirm",
    title: "Confirm new email",
    group: "auth",
    category: "transactional",
    trigger: "User changes their account email",
    build: auth.changeEmailConfirm,
    samples: { default: { name: "Divyansh", confirmLink: "https://clipiro.com/change-email?t=abc123" } },
  }),
  "login-alert": entry({
    id: "login-alert",
    title: "New sign-in alert",
    group: "auth",
    category: "transactional",
    trigger: "A sign-in from an unrecognised device",
    build: auth.loginAlert,
    samples: {
      default: {
        name: "Divyansh",
        time: "5 August 2026 at 15:42 IST",
        location: "Mumbai, India",
        device: "Chrome on Windows",
      },
    },
  }),
  "password-changed": entry({
    id: "password-changed",
    title: "Password changed",
    group: "auth",
    category: "transactional",
    trigger: "A password change succeeds",
    build: auth.passwordChanged,
    samples: { default: { name: "Divyansh", time: "5 August 2026 at 15:42 IST" } },
  }),
  "email-changed": entry({
    id: "email-changed",
    title: "Email changed",
    group: "auth",
    category: "transactional",
    trigger: "A change of email address is confirmed (sent to the old address)",
    build: auth.emailChanged,
    samples: { default: { name: "Divyansh", newEmail: "new@example.com", time: "5 August 2026 at 15:42 IST" } },
  }),
  "two-factor-changed": entry({
    id: "two-factor-changed",
    title: "Two-factor changed",
    group: "auth",
    category: "transactional",
    trigger: "2FA switched on or off",
    build: auth.twoFactorChanged,
    samples: {
      enabled: { name: "Divyansh", enabled: true, time: "5 August 2026 at 15:42 IST" },
      disabled: { name: "Divyansh", enabled: false, time: "5 August 2026 at 15:42 IST" },
    },
  }),
  "two-factor-lockout": entry({
    id: "two-factor-lockout",
    title: "Two-factor lockout",
    group: "auth",
    category: "transactional",
    trigger: "Too many wrong 2FA codes for one account; the second factor is paused",
    build: auth.twoFactorLockout,
    samples: { default: { name: "Divyansh", time: "5 August 2026 at 15:42 IST", minutes: 15 } },
  }),
  "account-export-ready": entry({
    id: "account-export-ready",
    title: "Data export ready",
    group: "auth",
    category: "transactional",
    trigger: "A requested GDPR data export finishes building",
    build: auth.accountExportReady,
    samples: { default: { name: "Divyansh", downloadUrl: "https://clipiro.com/export/abc123.zip" } },
  }),

  // ── Billing ───────────────────────────────────────────────────────────────
  "purchase-confirmation": entry({
    id: "purchase-confirmation",
    title: "Payment confirmed (receipt)",
    group: "billing",
    category: "transactional",
    trigger: "Razorpay one-off purchase or first subscription charge",
    build: billing.purchaseConfirmation,
    samples: {
      subscription: {
        userName: "Divyansh",
        planName: "Agency Monthly",
        creditsAdded: 500,
        amountInPaise: 129900,
        orderId: "order_QxYz1234abcd",
        isSubscription: true,
      },
      "credit pack": {
        userName: "Divyansh",
        planName: "Starter Pack",
        creditsAdded: 100,
        amountInPaise: 29900,
        orderId: "order_QxYz9876wxyz",
        isSubscription: false,
      },
      "minute pack": {
        userName: "Divyansh",
        planName: "300 Clip Minutes",
        creditsAdded: 0,
        minutesAdded: 300,
        amountInPaise: 199900,
        orderId: "order_QxYzMin300",
        isSubscription: false,
      },
      "subscription with Clip Minutes": {
        userName: "Divyansh",
        planName: "Pro (Monthly)",
        creditsAdded: 160,
        minutesAdded: 400,
        amountInPaise: 219900,
        orderId: "order_QxYzPro",
        isSubscription: true,
      },
      "with GST invoice": {
        userName: "Divyansh",
        planName: "Agency Monthly",
        creditsAdded: 500,
        amountInPaise: 129900,
        orderId: "order_QxYz1234abcd",
        isSubscription: true,
        invoiceNumber: "CLP/2627/000001",
      },
    },
  }),
  "clip-minutes-launch": entry({
    id: "clip-minutes-launch",
    title: "Auto Clips move to Clip Minutes (switch-day notice)",
    group: "billing",
    // A change to what a paying subscriber receives is a service notice owed to
    // them regardless of marketing opt-outs — see the template's own comment.
    category: "transactional",
    trigger: "One-off: scripts/send-clip-minutes-announcement.ts on switch day",
    build: billing.clipMinutesLaunch,
    samples: {
      creator: {
        name: "Divyansh", tier: "creator", monthlyMinutes: 150, minutesBalance: 150,
        newMonthlyCredits: 50, currentMonthlyCredits: 60, renewsAt: D("2026-10-20"),
      },
      "annual pro": {
        name: "Divyansh", tier: "pro", monthlyMinutes: 400, minutesBalance: 400,
        newMonthlyCredits: 150, currentMonthlyCredits: 160, renewsAt: D("2027-03-02"),
      },
      "studio (no credit change)": {
        name: "Divyansh", tier: "studio", monthlyMinutes: 1000, minutesBalance: 1000,
        newMonthlyCredits: 400, currentMonthlyCredits: 400, renewsAt: D("2026-10-11"),
      },
      free: {
        name: "Divyansh", tier: "free", monthlyMinutes: 30, minutesBalance: 30,
        newMonthlyCredits: 10, currentMonthlyCredits: 10, renewsAt: null,
      },
    },
  }),
  "subscription-renewed": entry({
    id: "subscription-renewed",
    title: "Subscription renewed",
    group: "billing",
    category: "transactional",
    trigger: "Recurring Razorpay charge succeeds",
    build: billing.subscriptionRenewed,
    samples: {
      default: { name: "Divyansh", amountInPaise: 129900, creditsAdded: 500, nextChargeAt: D("2026-09-05") },
      "with Clip Minutes": { name: "Divyansh", amountInPaise: 499900, creditsAdded: 400, minutesAdded: 1000, nextChargeAt: D("2026-10-05") },
      "no next charge": { name: "Divyansh", amountInPaise: 129900, creditsAdded: 500, nextChargeAt: null },
      "with GST invoice": {
        name: "Divyansh", amountInPaise: 129900, creditsAdded: 500, nextChargeAt: D("2026-09-05"),
        invoiceNumber: "CLP/2627/000002",
      },
    },
  }),
  "payment-failed": entry({
    id: "payment-failed",
    title: "Payment failed (dunning)",
    group: "billing",
    category: "transactional",
    trigger: "Razorpay payment.failed webhook, once per cooldown window",
    build: billing.paymentFailed,
    samples: {
      "with reason": { name: "Divyansh", reason: "Card expired", attempt: 1 },
      "later attempt": { name: "Divyansh", reason: "Insufficient funds", attempt: 3 },
      "no reason": { name: "Divyansh", reason: null, attempt: 1 },
    },
  }),
  "trial-started": entry({
    id: "trial-started",
    title: "Trial started",
    group: "billing",
    category: "transactional",
    trigger: "subscription.authenticated webhook for a trial subscription",
    build: billing.trialStarted,
    samples: {
      default: { name: "Divyansh", planName: "Pro", priceInPaise: 219900, trialCredits: 25, endsAt: SOON },
      "no price": { name: "Divyansh", planName: "Pro", priceInPaise: 0, trialCredits: 25, endsAt: SOON },
      USD: { name: "Divyansh", planName: "Pro", priceInPaise: 2900, trialCredits: 25, endsAt: SOON, currency: "USD" },
    },
  }),
  "trial-ending": entry({
    id: "trial-ending",
    title: "Trial ending",
    group: "billing",
    category: "transactional",
    trigger: "Cron, one day before a trial converts",
    build: billing.trialEnding,
    samples: {
      default: { name: "Divyansh", planName: "Agency", priceInPaise: 129900, endsAt: SOON },
      "no price": { name: "Divyansh", planName: "Agency", priceInPaise: 0, endsAt: null },
      USD: { name: "Divyansh", planName: "Pro", priceInPaise: 2900, endsAt: SOON, currency: "USD" },
    },
  }),
  "subscription-cancelled": entry({
    id: "subscription-cancelled",
    title: "Subscription cancelled",
    group: "billing",
    category: "transactional",
    trigger: "User cancels their renewal",
    build: billing.subscriptionCancelled,
    samples: { default: { name: "Divyansh", accessUntil: SOON } },
  }),
  "subscription-expiry-warning": entry({
    id: "subscription-expiry-warning",
    title: "Subscription expiring",
    group: "billing",
    category: "creditAlerts",
    trigger: "Cron at 7, 3 and 1 days before a cancelled or prepaid plan ends; for an auto-renewing plan only when the bank must approve the renewal",
    build: billing.subscriptionExpiryWarning,
    samples: {
      "7 days": { name: "Divyansh", planName: "Agency", daysLeft: 7, expiryDate: SOON },
      "1 day (urgent)": { name: "Divyansh", planName: "Agency", daysLeft: 1, expiryDate: SOON },
      "Auto-renewing, bank approval": { name: "Divyansh", planName: "Agency (Yearly)", daysLeft: 3, expiryDate: SOON, renewalNeedsApproval: true, autoRenews: true },
    },
  }),
  "subscription-expired": entry({
    id: "subscription-expired",
    title: "Subscription expired",
    group: "billing",
    category: "creditAlerts",
    trigger: "Cron, once the plan has lapsed",
    build: billing.subscriptionExpired,
    samples: { default: { name: "Divyansh", planName: "Agency", creditsRemaining: 42 } },
  }),

  // ── Credits ───────────────────────────────────────────────────────────────
  "credits-refilled": entry({
    id: "credits-refilled",
    title: "Monthly credits refilled",
    group: "credits",
    category: "creditAlerts",
    trigger: "Monthly refill cron",
    build: credits.creditsRefilled,
    samples: {
      default: { name: "Divyansh", creditsAdded: 500, newBalance: 542 },
      "with Clip Minutes": { name: "Divyansh", creditsAdded: 400, newBalance: 431, minutesAdded: 1000, minutesBalance: 1240 },
    },
  }),
  "quest-rank-reward": entry({
    id: "quest-rank-reward",
    title: "Onboarding rank reward",
    group: "credits",
    category: "creditAlerts",
    trigger: "A user crosses an onboarding quest rank and is granted bonus Clip Minutes",
    build: credits.questRankReward,
    samples: {
      default: { name: "Divyansh", level: "Pro Creator", minutesAdded: 30, newBalance: 75 },
      "top rank": { name: "Divyansh", level: "Clipiro Master", minutesAdded: 60, newBalance: 135 },
    },
  }),
  "low-credits": entry({
    id: "low-credits",
    title: "Low credits warning",
    group: "credits",
    category: "usageAlerts",
    trigger: "Balance drops below ~20% of the monthly allocation",
    build: credits.lowCredits,
    samples: {
      default: { name: "Divyansh", creditsLeft: 12, estimatedVideos: 4 },
      "one left": { name: "Divyansh", creditsLeft: 1, estimatedVideos: 1 },
    },
  }),
  "low-minutes": entry({
    id: "low-minutes",
    title: "Low Clip Minutes warning",
    group: "credits",
    category: "usageAlerts",
    trigger: "A minutes spend leaves the balance at or under ~20% of the monthly minutes (once per cycle)",
    build: credits.lowMinutes,
    samples: {
      subscriber: { name: "Divyansh", minutesLeft: 28, tier: "creator" },
      free: { name: "Divyansh", minutesLeft: 4, tier: "free" },
    },
  }),
  "zero-credits": entry({
    id: "zero-credits",
    title: "Out of credits",
    group: "credits",
    category: "usageAlerts",
    trigger: "A render is attempted with a zero balance",
    build: credits.zeroCredits,
    samples: { default: { name: "Divyansh" } },
  }),
  "unused-credits": entry({
    id: "unused-credits",
    title: "Unused credits reminder",
    group: "credits",
    category: "creditAlerts",
    trigger: "Mid-month re-engagement cron",
    build: credits.unusedCredits,
    samples: { default: { name: "Divyansh", creditsLeft: 380, nextRefillAt: SOON } },
  }),
  "auto-topup-prompt": entry({
    id: "auto-topup-prompt",
    title: "Auto top-up prompt",
    group: "credits",
    category: "usageAlerts",
    trigger: "Balance crosses the auto-top-up threshold (max one per hour)",
    build: credits.autoTopupPrompt,
    samples: {
      default: {
        name: "Divyansh",
        balance: 8,
        packName: "Starter Pack (+100 credits)",
        checkoutUrl: "https://clipiro.com/checkout?pack=starter",
      },
    },
  }),

  // ── Generations ───────────────────────────────────────────────────────────
  "clips-ready": entry({
    id: "clips-ready",
    title: "Your clips are ready",
    group: "generations",
    category: "transactional",
    trigger: "An Auto Clip render finishes with at least one successful clip",
    build: generations.clipsReady,
    samples: {
      default: { name: "Divyansh", readyCount: 3, href: "https://clipiro.com/dashboard/projects/abc123" },
      "single clip": { name: "Divyansh", readyCount: 1, href: "https://clipiro.com/dashboard/projects/abc123" },
    },
  }),

  // ── Lifecycle ─────────────────────────────────────────────────────────────
  welcome: entry({
    id: "welcome",
    title: "Welcome",
    group: "lifecycle",
    category: "productUpdates",
    trigger: "Registration, and Google OAuth first sign-in",
    build: lifecycle.welcome,
    samples: { default: { firstName: "Divyansh", minutes: 30 } },
  }),
  "first-run-nudge": entry({
    id: "first-run-nudge",
    title: "First-run nudge (1 hour)",
    group: "lifecycle",
    category: "productUpdates",
    trigger: "Onboarding cron, 1–24h after signup if no AutoClip run was started",
    build: lifecycle.firstRunNudge,
    samples: {
      gaming: { name: "Divyansh", minutesLeft: 30, intendedUse: "gaming" },
      "no answer": { name: "Divyansh", minutesLeft: 30, intendedUse: null },
    },
  }),
  "onboarding-day-1": entry({
    id: "onboarding-day-1",
    title: "Onboarding day 1",
    group: "lifecycle",
    category: "productUpdates",
    trigger: "Cron, one day after signup if no AutoClip run was started",
    build: lifecycle.onboardingDay1,
    samples: { default: { name: "Divyansh", minutesLeft: 30 } },
  }),
  "onboarding-day-3": entry({
    id: "onboarding-day-3",
    title: "Onboarding day 3",
    group: "lifecycle",
    category: "productUpdates",
    trigger: "Cron, three days after signup — branches on whether they've created anything",
    build: lifecycle.onboardingDay3,
    samples: {
      "has created": { name: "Divyansh", clipCount: 12, hasUsed: true },
      "not started": { name: "Divyansh", clipCount: 0, hasUsed: false },
    },
  }),
  "onboarding-day-7": entry({
    id: "onboarding-day-7",
    title: "Onboarding day 7",
    group: "lifecycle",
    category: "productUpdates",
    trigger: "Cron, one week after signup (free users only)",
    build: lifecycle.onboardingDay7,
    samples: { default: { name: "Divyansh", minutesLeft: 18 } },
  }),
  "minutes-expiring": entry({
    id: "minutes-expiring",
    title: "Free minutes expiring",
    group: "lifecycle",
    category: "usageAlerts",
    trigger: "Onboarding cron, ~3 days before a free account's bonus Clip Minutes expire (once per expiry)",
    build: lifecycle.minutesExpiring,
    samples: {
      "trial open": { name: "Divyansh", minutesLeft: 12, expiresAt: new Date("2026-12-20T00:00:00Z"), trialEligible: true },
      "trial used": { name: "Divyansh", minutesLeft: 4, expiresAt: new Date("2026-12-20T00:00:00Z"), trialEligible: false },
    },
  }),
  "holiday-checkout-reminder": entry({
    id: "holiday-checkout-reminder",
    title: "Holiday sale: checkout not finished",
    group: "lifecycle",
    category: "marketingEmails",
    trigger: "Onboarding cron, 3h+ after an unfinished checkout during the Christmas or New Year sale (once per sale)",
    build: lifecycle.holidayCheckoutReminder,
    samples: {
      "Christmas, minute pack": { name: "Divyansh", offer: { sale: "xmas", what: "pack", name: "300 Clip Minutes", minutes: 300 } },
      "Christmas, plan": { name: "Divyansh", offer: { sale: "xmas", what: "plan", name: "Pro", minutes: 300 } },
      "New Year, yearly": { name: "Divyansh", offer: { sale: "ny", yearly: true } },
      "New Year, monthly": { name: "Divyansh", offer: { sale: "ny", yearly: false } },
    },
  }),
  "reengagement-7d": entry({
    id: "reengagement-7d",
    title: "Re-engagement (7 days)",
    group: "lifecycle",
    category: "marketingEmails",
    trigger: "Cron, seven days inactive",
    build: lifecycle.reengagement7Day,
    samples: { default: { name: "Divyansh", minutesLeft: 25 } },
  }),
  "reengagement-30d": entry({
    id: "reengagement-30d",
    title: "Re-engagement (30 days)",
    group: "lifecycle",
    category: "marketingEmails",
    trigger: "Cron, thirty days inactive (win-back)",
    build: lifecycle.reengagement30Day,
    samples: { default: { name: "Divyansh", minutesLeft: 25, daysSinceLogin: 34 } },
  }),
  "first-video-success": entry({
    id: "first-video-success",
    title: "First video success",
    group: "lifecycle",
    category: "marketingEmails",
    trigger: "Onboarding cron, 2+ hours after a free user's first completed AutoClip run",
    build: lifecycle.firstVideoSuccess,
    samples: { default: { name: "Divyansh", clipCount: 8 } },
  }),

  // ── Affiliate ─────────────────────────────────────────────────────────────
  "affiliate-referral-signup": entry({
    id: "affiliate-referral-signup",
    title: "Referral signed up",
    group: "affiliate",
    category: "productUpdates",
    trigger: "Someone registers through an affiliate link",
    build: affiliate.referralSignup,
    samples: {
      default: { affiliateName: "Divyansh", referredName: "Aarav Sharma", totalReferrals: 12 },
    },
  }),
  "affiliate-commission": entry({
    id: "affiliate-commission",
    title: "Commission earned",
    group: "affiliate",
    category: "productUpdates",
    trigger: "A referred user makes a purchase",
    build: affiliate.commissionEarned,
    samples: {
      default: {
        affiliateName: "Divyansh",
        commission: 389.7,
        baseAmount: 1299,
        totalEarned: 4821.5,
        availableAt: D("2026-09-04"),
      },
    },
  }),
  "commission-available": entry({
    id: "commission-available",
    title: "Commission ready for payout",
    group: "affiliate",
    category: "productUpdates",
    trigger: "Payout cron, once the 30-day hold expires",
    build: affiliate.commissionAvailable,
    samples: { default: { affiliateName: "Divyansh", amount: 4821.5 } },
  }),

  // ── Reviews ───────────────────────────────────────────────────────────────
  "review-published": entry({
    id: "review-published",
    title: "Review published",
    group: "reviews",
    category: "productUpdates",
    trigger: "An admin approves a review",
    build: reviews.reviewPublished,
    samples: { default: { name: "Divyansh", reviewUrl: "https://clipiro.com/reviews/abc123" } },
  }),
  "review-rejected": entry({
    id: "review-rejected",
    title: "Review not approved",
    group: "reviews",
    category: "productUpdates",
    trigger: "An admin rejects a review",
    build: reviews.reviewRejected,
    samples: {
      "with reason": { name: "Divyansh", reason: "Contains a competitor's contact details." },
      "no reason": { name: "Divyansh" },
    },
  }),
  "review-reply": entry({
    id: "review-reply",
    title: "Reply to your review",
    group: "reviews",
    category: "productUpdates",
    trigger: "An admin replies publicly to a review",
    build: reviews.reviewReply,
    samples: { default: { name: "Divyansh", reviewUrl: "https://clipiro.com/reviews/abc123" } },
  }),
  "review-prompt": entry({
    id: "review-prompt",
    title: "Review prompt",
    group: "reviews",
    category: "reviewPrompts",
    trigger: "Review-prompt cron, and after a qualifying purchase",
    build: reviews.reviewPrompt,
    samples: { default: { name: "Divyansh", reviewUrl: "https://clipiro.com/reviews/new" } },
  }),
  "review-drip-1": entry({
    id: "review-drip-1",
    title: "Review drip 1",
    group: "reviews",
    category: "reviewPrompts",
    trigger: "Drip cron, stage 1 — tracked (open + click)",
    build: reviews.reviewDrip1,
    samples: {
      default: {
        name: "Divyansh",
        ctaUrl: "https://clipiro.com/api/reviews/email-track/click?t=tok&stage=1",
        pixelUrl: "https://clipiro.com/api/reviews/email-track/open?t=tok&stage=1",
      },
    },
  }),
  "review-drip-2": entry({
    id: "review-drip-2",
    title: "Review drip 2",
    group: "reviews",
    category: "reviewPrompts",
    trigger: "Drip cron, stage 2 — tracked",
    build: reviews.reviewDrip2,
    samples: {
      default: {
        name: "Divyansh",
        ctaUrl: "https://clipiro.com/api/reviews/email-track/click?t=tok&stage=2",
        pixelUrl: "https://clipiro.com/api/reviews/email-track/open?t=tok&stage=2",
      },
    },
  }),
  "review-drip-3": entry({
    id: "review-drip-3",
    title: "Review drip 3 (final)",
    group: "reviews",
    category: "reviewPrompts",
    trigger: "Drip cron, stage 3 — tracked, final reminder",
    build: reviews.reviewDrip3,
    samples: {
      default: {
        name: "Divyansh",
        ctaUrl: "https://clipiro.com/api/reviews/email-track/click?t=tok&stage=3",
        pixelUrl: "https://clipiro.com/api/reviews/email-track/open?t=tok&stage=3",
      },
    },
  }),

  // ── Social ────────────────────────────────────────────────────────────────
  "social-digest": entry({
    id: "social-digest",
    title: "Social weekly digest",
    group: "social",
    category: "weeklySummary",
    trigger: "Weekly social-refresh cron (?job=digest)",
    build: social.socialDigest,
    samples: {
      default: {
        name: "Divyansh",
        accounts: [
          { platform: "YouTube", name: "Divyansh Babu", followers: 94, followerDelta: 6, postsThisWeek: 3 },
          { platform: "Instagram", name: "@divyansh.creates", followers: 12400, followerDelta: -128, postsThisWeek: 5 },
        ],
      },
      "single account": {
        name: "Divyansh",
        accounts: [
          { platform: "YouTube", name: "Divyansh Babu", followers: null, followerDelta: null, postsThisWeek: 0 },
        ],
      },
    },
  }),
  "social-report-ready": entry({
    id: "social-report-ready",
    title: "Scheduled report ready",
    group: "social",
    category: "transactional",
    trigger: "A report with recipients finishes building (scheduled or manual)",
    build: social.socialReportReady,
    samples: {
      default: {
        name: "Divyansh",
        reportName: "Monthly performance",
        period: "monthly",
        downloadUrl: "https://clipiro.com/dashboard/social-tracker/settings#reports",
      },
    },
  }),

  // ── Admin ─────────────────────────────────────────────────────────────────
  "admin-ops-digest": entry({
    id: "admin-ops-digest",
    title: "Weekly ops digest (internal)",
    group: "admin",
    category: "transactional",
    trigger: "Weekly admin-digest cron, to every admin",
    build: admin.opsDigest,
    samples: {
      "healthy week": {
        mrrInPaise: 48200000,
        revenueMtdInPaise: 21400000,
        newUsers7d: 214,
        activeSubscribers: 371,
        generations7d: 4821,
        failedGenerations7d: 0,
        syncFailuresToday: 0,
        newReviews7d: 9,
        pendingReviews: 0,
        reportedReviews: 0,
      },
      "problems to chase": {
        mrrInPaise: 48200000,
        revenueMtdInPaise: 21400000,
        newUsers7d: 214,
        activeSubscribers: 371,
        generations7d: 4821,
        failedGenerations7d: 37,
        syncFailuresToday: 4,
        newReviews7d: 9,
        pendingReviews: 6,
        reportedReviews: 2,
      },
    },
  }),
  "contact-message": entry({
    id: "contact-message",
    title: "Contact form submission (internal)",
    group: "admin",
    category: "transactional",
    trigger: "A visitor submits the /contact page form",
    build: admin.contactMessage,
    samples: {
      default: {
        name: "Aarav Sharma",
        email: "aarav@example.com",
        subjectLabel: "Technical support / account issues",
        message: "Hi, I can't access my last render, could you help?",
      },
    },
  }),
  "admin-affiliate-payout-ready": entry({
    id: "admin-affiliate-payout-ready",
    title: "Affiliate payout ready (internal)",
    group: "admin",
    category: "transactional",
    trigger: "An affiliate crosses the payout threshold or requests one",
    build: admin.affiliatePayoutReady,
    samples: {
      threshold: {
        affiliateName: "Aarav Sharma",
        affiliateEmail: "aarav@example.com",
        affiliateCode: "AARAV20",
        availableAmount: 5240,
        minPayoutAmount: 1000,
        trigger: "threshold" as const,
      },
      requested: {
        affiliateName: "Aarav Sharma",
        affiliateEmail: "aarav@example.com",
        affiliateCode: "AARAV20",
        availableAmount: 1250,
        minPayoutAmount: 1000,
        trigger: "requested" as const,
      },
    },
  }),
  "admin-new-signup": entry({
    id: "admin-new-signup",
    title: "New signup (internal)",
    group: "admin",
    category: "transactional",
    trigger: "A new account is created (email or Google); toggled in Admin → Operations → Notifications",
    build: admin.newSignup,
    samples: {
      email: {
        userId: "usr_123",
        name: "Aarav Sharma",
        email: "aarav@example.com",
        method: "email" as const,
        referralCode: "AARAV20",
        signedUpAt: "22 October 2026, 14:05 IST",
      },
      google: {
        userId: "usr_456",
        name: null,
        email: "priya@example.com",
        method: "google" as const,
        signedUpAt: "22 October 2026, 14:07 IST",
      },
    },
  }),
  "admin-daily-digest": entry({
    id: "admin-daily-digest",
    title: "Daily staff summary (internal)",
    group: "admin",
    category: "transactional",
    trigger: "admin-daily-digest cron at 09:00 IST when Notifications → signup emails is set to Daily",
    build: admin.dailyDigest,
    samples: {
      default: {
        dateLabel: "19 Nov 2026",
        signups: 6,
        signupsGoogle: 4,
        startedAutoClip: 2,
        newSignups: [
          { userId: "u1", email: "aarav@example.com", name: "Aarav", method: "google" as const, intendedUse: "gaming", cameFrom: "instagram", startedAutoClip: true },
          { userId: "u2", email: "priya@example.com", name: null, method: "email" as const, intendedUse: null, cameFrom: "google.com", startedAutoClip: false },
        ],
        moreSignups: 4,
        stuck: [{ userId: "u9", email: "rohan@example.com" }],
        stuckTotal: 1,
        runsStarted: 5,
        runsReady: 4,
        runsFailed: 1,
        topFailureReasons: [{ reason: "We couldn't download this project's video. Please try again.", count: 1 }],
        paymentsCount: 1,
        revenueInPaise: 79900,
        firstTimePayers: 1,
        trialsStarted: 0,
        paymentFailures: 0,
        cancellations: 0,
      },
      "quiet day": {
        dateLabel: "20 Nov 2026",
        signups: 0, signupsGoogle: 0, startedAutoClip: 0, newSignups: [], moreSignups: 0,
        stuck: [], stuckTotal: 0, runsStarted: 0, runsReady: 0, runsFailed: 0, topFailureReasons: [],
        paymentsCount: 0, revenueInPaise: 0, firstTimePayers: 0, trialsStarted: 0, paymentFailures: 0, cancellations: 0,
      },
    },
  }),
  "admin-staff-alert": entry({
    id: "admin-staff-alert",
    title: "Instant staff alert (internal)",
    group: "admin",
    category: "transactional",
    trigger: "First payment, failed renewal, refund, chargeback or a burst of failed AutoClip runs (Notifications → money alerts)",
    build: admin.staffAlert,
    samples: {
      "first payment": {
        title: "First payment: priya@example.com",
        summary: "A user paid for the first time.",
        tone: "success" as const,
        rows: [{ label: "Amount", value: "₹799.00" }, { label: "Plan", value: "Creator" }],
        href: "/admin/users/u2",
        hrefLabel: "Open user",
      },
      "failure burst": {
        title: "3 AutoClip runs failed in the last hour",
        summary: "Several runs failed close together. Check Admin → Operations → Jobs and Sentry.",
        tone: "danger" as const,
        rows: [{ label: "Most common reason", value: "We couldn't download this project's video." }],
        href: "/admin/ops",
        hrefLabel: "Open operations",
      },
    },
  }),

  // ── Newsletter ────────────────────────────────────────────────────────────
  "newsletter-confirm": entry({
    id: "newsletter-confirm",
    title: "Newsletter double opt-in",
    group: "newsletter",
    category: "transactional",
    trigger: "Blog newsletter signup — the confirmation itself is not marketing",
    build: newsletter.newsletterConfirm,
    samples: { default: { confirmUrl: "https://clipiro.com/api/newsletter/confirm?t=abc123" } },
  }),

  // ── Announcements ────────────────────────────────────────────────────────
  // Same build function registered under both audiences — content is
  // identical, only the opt-out category (and therefore the unsubscribe
  // link) differs. See FeatureAnnouncement in schema.prisma and
  // app/api/cron/feature-announcements.
  "feature-announcement": entry({
    id: "feature-announcement",
    title: "Feature announcement",
    group: "announcements",
    category: "featureReleases",
    trigger: "Admin publishes a FeatureAnnouncement with audience=featureReleases",
    build: announcements.featureAnnouncement,
    samples: {
      default: {
        name: "Alex",
        title: "New: AI Voiceover now supports 12 languages",
        body: "You can now generate voiceovers in Hindi, Spanish, French, and 9 more languages, right from the same tool you already use.",
        ctaLabel: "Try it now",
        ctaUrl: "https://clipiro.com/dashboard",
      },
    },
  }),
  // Admin → Campaigns (app/api/cron/email-campaigns). Marketing: honours the
  // marketingEmails opt-out and carries a one-click unsubscribe.
  campaign: entry({
    id: "campaign",
    title: "Marketing campaign",
    group: "announcements",
    category: "marketingEmails",
    trigger: "Admin schedules a campaign on Admin → Campaigns; sent in throttled batches",
    build: campaigns.campaign,
    samples: {
      default: {
        name: "Divyansh",
        subject: "Black Friday: 2x Clip Minutes starts now",
        preheader: "Every minute pack doubled, and month one of any new plan. Ends 30 Nov.",
        utmCampaign: "black-friday-2026",
        blocks: [
          { kind: "heading", text: "Hi {{name}}, Black Friday is live" },
          { kind: "paragraph", text: "For one week only, every Clip Minutes pack comes with double the minutes.\n\nNew plans get their first month of minutes doubled too." },
          { kind: "offer", label: "Pro plan, first month", price: "800 Clip Minutes", was: "400 Clip Minutes", caption: "Ends 30 Nov, 11:59 PM IST" },
          { kind: "coupon", code: "BF26", caption: "Applied automatically at checkout" },
          { kind: "list", items: ["2x minutes on every pack", "Month one doubled on new plans", "INR and USD"] },
          { kind: "button", label: "Get 2x minutes", href: "/pricing" },
        ],
      },
    },
  }),
  "newsletter-broadcast": entry({
    id: "newsletter-broadcast",
    title: "Newsletter broadcast",
    group: "announcements",
    category: "newsletter",
    trigger: "Admin publishes a FeatureAnnouncement with audience=newsletter",
    build: announcements.featureAnnouncement,
    samples: {
      default: {
        name: "Alex",
        title: "This month at Clipiro",
        body: "A roundup of what shipped, what's coming, and a few creator tips from the community.",
        ctaLabel: "Read more",
        ctaUrl: "https://clipiro.com/dashboard",
      },
    },
  }),
};

export type EmailId = keyof typeof EMAIL_REGISTRY;

export const GROUP_LABELS: Record<EmailGroup, string> = {
  auth: "Auth & security",
  billing: "Billing & receipts",
  credits: "Credits",
  generations: "Renders",
  lifecycle: "Lifecycle & onboarding",
  affiliate: "Affiliate",
  reviews: "Reviews",
  social: "Social Tracker",
  admin: "Admin (internal)",
  newsletter: "Newsletter",
  announcements: "Announcements",
};

export const GROUP_ORDER: EmailGroup[] = [
  "auth",
  "billing",
  "credits",
  "generations",
  "lifecycle",
  "affiliate",
  "reviews",
  "social",
  "admin",
  "newsletter",
  "announcements",
];
