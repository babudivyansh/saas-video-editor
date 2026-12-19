import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  sendSubscriptionExpiryWarningEmail,
  sendSubscriptionExpiredEmail,
  sendTrialEndingEmail,
} from "@/lib/email";
import { shouldSendCategory } from "@/lib/notifications";
import { parseCurrency } from "@/lib/currency-shared";
import { getPlanPriceMinor } from "@/lib/currency";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notify";
import { env } from "@/lib/env";
import { cronSecretMatches } from "@/lib/cron-auth";
import { renewalNeedsApproval } from "@/lib/plans/tiers";
import { greetingName } from "@/lib/display-name";
import { withCronTracking } from "@/lib/cron-tracking";
import { planEndEmailKind } from "@/lib/billing/plan-end-email";

// Daily cron — fires subscription expiry warnings (7d, 3d, 1d before) and
// "subscription expired" emails the day after expiry.
//
//   GET /api/cron/subscription-reminder
//   Authorization: Bearer <CRON_SECRET>
//
// Set expiryReminderSentAt to the threshold string ("7d","3d","1d","expired")
// so each user gets at most one email per threshold per subscription term.

async function handleGET(req: NextRequest) {
  const secret = env.CRON_SECRET;
  if (!secret || !cronSecretMatches(req, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const results = { warned7d: 0, warned3d: 0, warned1d: 0, expired: 0, trialEnding: 0, errors: 0 };

  // ── Helper: days from now ────────────────────────────────────────────────
  function daysFromNow(d: number) {
    const t = new Date(now);
    t.setDate(t.getDate() + d);
    return t;
  }

  // ── 1. 7-day warning ─────────────────────────────────────────────────────
  try {
    const target = daysFromNow(7);
    const windowStart = new Date(target); windowStart.setHours(0, 0, 0, 0);
    const windowEnd = new Date(target);   windowEnd.setHours(23, 59, 59, 999);

    const users = await prisma.user.findMany({
      where: {
        subscriptionEndsAt: { gte: windowStart, lte: windowEnd },
        NOT: { expiryReminderSentAt: { equals: new Date("2000-01-07") } }, // placeholder, use string tracking below
      },
      select: { id: true, email: true, name: true, subscriptionEndsAt: true, planId: true, expiryReminderSentAt: true, subscriptionCurrency: true, subscriptionCancelledAt: true, razorpaySubscriptionId: true, trialEndsAt: true },
    });

    for (const u of users) {
      // Skip if we already sent the 7d warning (sentAt stored as day offset marker)
      const sentMarker = u.expiryReminderSentAt?.toISOString().slice(0, 10);
      const targetMarker = windowStart.toISOString().slice(0, 10);
      if (sentMarker === targetMarker) continue;

      try {
        const plan = u.planId ? await prisma.plan.findUnique({ where: { id: u.planId }, select: { name: true, priceInPaise: true } }) : null;
        const needsApproval = !!plan && renewalNeedsApproval({ priceInPaise: plan.priceInPaise, currency: u.subscriptionCurrency });
        const kind = planEndEmailKind(u, needsApproval, now);
        if (kind && (await shouldSendCategory(u.id, "creditAlerts"))) {
          await sendSubscriptionExpiryWarningEmail(
            u.email,
            greetingName(u.name),
            plan?.name ?? "Pro",
            7,
            u.subscriptionEndsAt!,
            needsApproval,
            kind === "renewing",
          );
        }
        await prisma.user.update({ where: { id: u.id }, data: { expiryReminderSentAt: windowStart } });
        results.warned7d++;
      } catch (e) {
        logger.error("cron/sub-reminder", `7d error for ${u.id}`, e);
        results.errors++;
      }
    }
  } catch (e) {
    logger.error("cron/sub-reminder", "7d batch error", e);
  }

  // ── 2. 3-day warning ─────────────────────────────────────────────────────
  try {
    const target = daysFromNow(3);
    const windowStart = new Date(target); windowStart.setHours(0, 0, 0, 0);
    const windowEnd = new Date(target);   windowEnd.setHours(23, 59, 59, 999);

    const users = await prisma.user.findMany({
      where: { subscriptionEndsAt: { gte: windowStart, lte: windowEnd } },
      select: { id: true, email: true, name: true, subscriptionEndsAt: true, planId: true, expiryReminderSentAt: true, subscriptionCurrency: true, subscriptionCancelledAt: true, razorpaySubscriptionId: true, trialEndsAt: true },
    });

    for (const u of users) {
      const sentMarker = u.expiryReminderSentAt?.toISOString().slice(0, 10);
      const targetMarker = windowStart.toISOString().slice(0, 10);
      if (sentMarker === targetMarker) continue;

      try {
        const plan = u.planId ? await prisma.plan.findUnique({ where: { id: u.planId }, select: { name: true, priceInPaise: true } }) : null;
        const needsApproval = !!plan && renewalNeedsApproval({ priceInPaise: plan.priceInPaise, currency: u.subscriptionCurrency });
        const kind = planEndEmailKind(u, needsApproval, now);
        if (kind && (await shouldSendCategory(u.id, "creditAlerts"))) {
          await sendSubscriptionExpiryWarningEmail(
            u.email,
            greetingName(u.name),
            plan?.name ?? "Pro",
            3,
            u.subscriptionEndsAt!,
            needsApproval,
            kind === "renewing",
          );
        }
        // The in-app notice and phone push (NOTIF-T2), once per term like the email.
        const planName = u.planId ? ((await prisma.plan.findUnique({ where: { id: u.planId }, select: { name: true } }))?.name ?? "Pro") : "Pro";
        const day = u.subscriptionEndsAt!.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
        await notify({
          userId: u.id,
          type: "subscription_renewing",
          title: u.subscriptionCancelledAt ? `Your ${planName} plan ends in 3 days` : `Your ${planName} plan renews in 3 days`,
          body: u.subscriptionCancelledAt ? `It ends on ${day}. Your work stays; renew any time.` : `It renews on ${day} with your saved payment method.`,
          href: "/dashboard?billing=1",
          metadata: { endsAt: u.subscriptionEndsAt!.toISOString() },
        });
        await prisma.user.update({ where: { id: u.id }, data: { expiryReminderSentAt: windowStart } });
        results.warned3d++;
      } catch (e) {
        logger.error("cron/sub-reminder", `3d error for ${u.id}`, e);
        results.errors++;
      }
    }
  } catch (e) {
    logger.error("cron/sub-reminder", "3d batch error", e);
  }

  // ── 3. 1-day warning ─────────────────────────────────────────────────────
  try {
    const target = daysFromNow(1);
    const windowStart = new Date(target); windowStart.setHours(0, 0, 0, 0);
    const windowEnd = new Date(target);   windowEnd.setHours(23, 59, 59, 999);

    const users = await prisma.user.findMany({
      where: { subscriptionEndsAt: { gte: windowStart, lte: windowEnd } },
      select: { id: true, email: true, name: true, subscriptionEndsAt: true, planId: true, expiryReminderSentAt: true, subscriptionCurrency: true, subscriptionCancelledAt: true, razorpaySubscriptionId: true, trialEndsAt: true },
    });

    for (const u of users) {
      const sentMarker = u.expiryReminderSentAt?.toISOString().slice(0, 10);
      const targetMarker = windowStart.toISOString().slice(0, 10);
      if (sentMarker === targetMarker) continue;

      try {
        const plan = u.planId ? await prisma.plan.findUnique({ where: { id: u.planId }, select: { name: true, priceInPaise: true } }) : null;
        const needsApproval = !!plan && renewalNeedsApproval({ priceInPaise: plan.priceInPaise, currency: u.subscriptionCurrency });
        const kind = planEndEmailKind(u, needsApproval, now);
        if (kind && (await shouldSendCategory(u.id, "creditAlerts"))) {
          await sendSubscriptionExpiryWarningEmail(
            u.email,
            greetingName(u.name),
            plan?.name ?? "Pro",
            1,
            u.subscriptionEndsAt!,
            needsApproval,
            kind === "renewing",
          );
        }
        await prisma.user.update({ where: { id: u.id }, data: { expiryReminderSentAt: windowStart } });
        results.warned1d++;
      } catch (e) {
        logger.error("cron/sub-reminder", `1d error for ${u.id}`, e);
        results.errors++;
      }
    }
  } catch (e) {
    logger.error("cron/sub-reminder", "1d batch error", e);
  }

  // ── 4. Expired yesterday ──────────────────────────────────────────────────
  try {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    const yesterdayEnd = new Date(yesterday);
    yesterdayEnd.setHours(23, 59, 59, 999);

    // These users had subscriptionEndsAt in the past — the refill-credits cron
    // has already cleared their sub. Find users who expired recently.
    const expiredUsers = await prisma.user.findMany({
      where: {
        subscriptionEndsAt: null,                // already cleared by refill-cron
        expiryReminderSentAt: { gte: yesterday, lte: yesterdayEnd }, // last reminder was sent yesterday
        planId: null,                             // plan cleared
      },
      select: { id: true, email: true, name: true, credits: true, expiryReminderSentAt: true },
    });

    for (const u of expiredUsers) {
      try {
        if (await shouldSendCategory(u.id, "creditAlerts")) {
          await sendSubscriptionExpiredEmail(u.email, greetingName(u.name), "Pro", u.credits);
        }
        await notify({
          userId: u.id,
          type: "subscription_expired",
          title: "Your plan has ended",
          body: "You’re on the Free plan now. Your projects and Assets are safe; pick a plan to get your minutes back.",
          href: "/dashboard?billing=1",
        });
        // Clear the marker so it won't fire again
        await prisma.user.update({ where: { id: u.id }, data: { expiryReminderSentAt: null } });
        results.expired++;
      } catch (e) {
        logger.error("cron/sub-reminder", `expired email error for ${u.id}`, e);
        results.errors++;
      }
    }
  } catch (e) {
    logger.error("cron/sub-reminder", "expired batch error", e);
  }

  // ── 5. Trial ending tomorrow ─────────────────────────────────────────────
  // trialEndsAt has been stored since the Pro trial shipped, but nothing
  // ever read it — trials converted to a paid charge with no warning at all,
  // which is both a support burden and, for a card-on-file trial, the kind of
  // surprise that earns a chargeback.
  try {
    const target = daysFromNow(1);
    const windowStart = new Date(target); windowStart.setHours(0, 0, 0, 0);
    const windowEnd = new Date(target); windowEnd.setHours(23, 59, 59, 999);

    // Deduped by the one-day window against a daily cron, the same basis the
    // 7d/3d/1d warnings use — there's no separate marker column for trials.
    const endingTrials = await prisma.user.findMany({
      // A cancelled trial will never be charged (the subscription was cancelled
      // outright — see POST /api/billing/cancel), so "you'll be charged
      // tomorrow" would be false and alarming.
      where: { trialEndsAt: { gte: windowStart, lte: windowEnd }, subscriptionCancelledAt: null },
      select: {
        id: true, email: true, name: true, trialEndsAt: true, subscriptionCurrency: true,
        plan: { select: { name: true, slug: true, priceInPaise: true } },
      },
    });

    for (const u of endingTrials) {
      try {
        // Not gated on a notification preference: this is the notice of a
        // mandate's first charge (the template is registered transactional),
        // and it used to be skipped for anyone who had turned off credit
        // alerts — they were charged with no warning at all.
        let currency = parseCurrency(u.subscriptionCurrency) ?? "INR";
        let price = u.plan?.priceInPaise ?? 0;
        if (currency === "USD" && u.plan) {
          try { price = await getPlanPriceMinor(u.plan.slug, u.plan.priceInPaise, "USD"); } catch { currency = "INR"; }
        }
        await sendTrialEndingEmail(
          u.email,
          greetingName(u.name),
          u.plan?.name ?? "Pro",
          price,
          u.trialEndsAt,
          currency,
        );
        results.trialEnding++;
      } catch (e) {
        logger.error("cron/sub-reminder", `trial-ending email error for ${u.id}`, e);
        results.errors++;
      }
    }
  } catch (e) {
    logger.error("cron/sub-reminder", "trial-ending batch error", e);
  }

  return NextResponse.json({ ok: true, ...results, at: now.toISOString() });
}

// Records when the run finished and whether it succeeded (lib/cron-tracking.ts).
export const GET = withCronTracking("subscription-reminder", handleGET);
