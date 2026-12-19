import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notify";
import { shouldSendCategory } from "@/lib/notifications";
import { sendPaymentFailedEmail } from "@/lib/email";
import { greetingName } from "@/lib/display-name";

// Dunning: what happens between a card being declined and a subscription
// actually ending.
//
// Before this existed, Razorpay's payment.failed and subscription.pending were
// unsubscribed and subscription.halted was log-only, so a failing subscription
// left no trace anywhere. The customer kept working (a successful charge sets
// the term to one month plus three days, and the refill cron then waits
// further), the billing page still read "Renews in N days", and the first
// signal to anyone was access disappearing.
//
// Deliberately conservative: nothing here revokes access or zeroes credits.
// That stays with the refill cron's lapse step, which now also cancels the
// mandate. This module's whole job is to record what happened and tell the
// person whose card it was.

/** Don't re-email on every retry — Razorpay can retry a failed charge several
 * times over days, and each one fires a webhook. */
const FAILURE_EMAIL_COOLDOWN_HOURS = 24;

/** Locate the subscription's owner, tolerating a lost local link. */
async function findOwner(subscriptionId: string, notesUserId?: string) {
  const bySub = await prisma.user.findUnique({
    where: { razorpaySubscriptionId: subscriptionId },
    select: { id: true, email: true, name: true, paymentFailedEmailSentAt: true, paymentFailureCount: true, subscriptionCancelledAt: true },
  });
  if (bySub) return bySub;
  if (!notesUserId) return null;
  // Same recovery as fulfillSubscriptionCharge: the link can be missing if the
  // account was lapsed locally while a renewal was still being retried.
  return prisma.user.findUnique({
    where: { id: notesUserId },
    select: { id: true, email: true, name: true, paymentFailedEmailSentAt: true, paymentFailureCount: true, subscriptionCancelledAt: true },
  });
}

export async function recordSubscriptionFailure(args: {
  subscriptionId: string;
  notesUserId?: string;
  type: "payment_failed" | "pending";
  reason: string | null;
}): Promise<void> {
  const { subscriptionId, notesUserId, type, reason } = args;
  const user = await findOwner(subscriptionId, notesUserId);
  if (!user) {
    logger.warn("dunning", `${type} for unknown subscription ${subscriptionId}`);
    return;
  }

  await prisma.subscriptionEvent.create({
    data: { userId: user.id, subscriptionId, type, reason },
  });

  // The customer already cancelled: a retry of the unpaid cycle (Razorpay keeps
  // going under cancel-at-cycle-end) is not news to act on, and "your payment
  // didn't go through, update your card" after "you've cancelled" is how the
  // 2026-11-27 trial customer was told. Keep the event, send nothing.
  if (user.subscriptionCancelledAt) return;

  const now = new Date();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      paymentFailedAt: now,
      paymentFailureCount: { increment: 1 },
    },
    select: { paymentFailureCount: true },
  });

  // In-app first: it's the signal that survives a spam folder, and the billing
  // page reads it to show the "update your card" banner.
  await notify({
    userId: user.id,
    type: "billing_payment_failed",
    title: "Your payment didn't go through",
    body: reason
      ? `We couldn't charge your card: ${reason}. Your plan stays active for now — we'll retry, or choose your plan again in Billing.`
      : "We couldn't charge your card. Your plan stays active for now — we'll retry, or choose your plan again in Billing.",
    href: "/dashboard?billing=1",
  }).catch((e) => logger.error("dunning", "in-app notify failed", e));

  const lastEmail = user.paymentFailedEmailSentAt;
  const cooledDown =
    !lastEmail || now.getTime() - lastEmail.getTime() > FAILURE_EMAIL_COOLDOWN_HOURS * 3600_000;
  if (!cooledDown) return;

  // Payment failure is a transactional message about money, not marketing —
  // but it is still routed through the preference check so a user who has
  // switched off billing alerts isn't overridden.
  const allowed = await shouldSendCategory(user.id, "creditAlerts").catch(() => true);
  if (!allowed) return;

  await prisma.user.update({ where: { id: user.id }, data: { paymentFailedEmailSentAt: now } });
  await sendPaymentFailedEmail(
    user.email,
    greetingName(user.name),
    reason,
    updated.paymentFailureCount,
  ).catch((e) => logger.error("dunning", `payment-failed email failed for ${user.id}`, e));
}

export async function recordSubscriptionLifecycle(args: {
  subscriptionId: string;
  notesUserId?: string;
  type: string;
}): Promise<void> {
  const { subscriptionId, notesUserId, type } = args;
  const user = await findOwner(subscriptionId, notesUserId);
  if (!user) {
    logger.warn("dunning", `${type} for unknown subscription ${subscriptionId}`);
    return;
  }

  await prisma.subscriptionEvent.create({
    data: { userId: user.id, subscriptionId, type },
  });

  // A cancellation Clipiro didn't make. Every in-app path (cancel button,
  // admin, refund, plan switch, account deactivation) sets
  // subscriptionCancelledAt and writes a "cancelled" event WITH a reason
  // before Razorpay's webhook arrives. If neither happened, the customer
  // revoked the mandate at their bank / UPI app (or it was cancelled on the
  // Razorpay dashboard). Before this, nothing changed on the account: a
  // trial whose mandate was revoked still read "first charge on <date>" in
  // billing, got the "you'll be charged" reminder, and counted as an active
  // trial in the admin. Access is untouched — it still runs to
  // subscriptionEndsAt, exactly as an in-app cancel does.
  if (type === "cancelled") {
    await markExternalCancel(user.id, subscriptionId).catch((e) =>
      logger.error("dunning", `could not mark external cancel for ${subscriptionId}`, e),
    );
  }

  // A halt is Razorpay giving up on the retries — the point at which the
  // customer genuinely needs to act, so it gets its own in-app notice.
  if (type === "halted" && !user.subscriptionCancelledAt) {
    await notify({
      userId: user.id,
      type: "billing_subscription_halted",
      title: "Your subscription is paused",
      body: "We couldn't collect your latest payment after several attempts. Choose a plan to restart — your credits are unaffected.",
      href: "/dashboard?billing=1",
    }).catch((e) => logger.error("dunning", "halt notify failed", e));
  }
}

async function markExternalCancel(userId: string, subscriptionId: string): Promise<void> {
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { razorpaySubscriptionId: true, subscriptionCancelledAt: true },
  });
  // Only the subscription on the account now: an old one cancelled by a
  // plan switch must not mark the new plan cancelled.
  if (!account || account.razorpaySubscriptionId !== subscriptionId || account.subscriptionCancelledAt) return;
  await prisma.user.updateMany({
    where: { id: userId, razorpaySubscriptionId: subscriptionId, subscriptionCancelledAt: null },
    data: { subscriptionCancelledAt: new Date() },
  });
  logger.info("dunning", `subscription ${subscriptionId} was cancelled outside Clipiro (mandate revoked or Razorpay dashboard)`);
}

/** Clear dunning state after a charge succeeds. */
export async function clearPaymentFailure(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { paymentFailedAt: null, paymentFailureCount: 0, paymentFailedEmailSentAt: null },
  }).catch((e) => logger.error("dunning", `could not clear failure state for ${userId}`, e));
}
