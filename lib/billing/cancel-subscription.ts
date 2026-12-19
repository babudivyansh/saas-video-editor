import { createRazorpay } from "@/lib/billing/razorpay-client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { sendSubscriptionCancelledEmail } from "@/lib/email";
import { greetingName } from "@/lib/display-name";

const razorpay = createRazorpay();

export type CancelSubscriptionResult =
  | { ok: true; subscriptionCancelledAt: Date | null; subscriptionEndsAt: Date | null }
  | { ok: false; status: 400 | 404 | 502; error: string };

// Cancels auto-renewal for a user's active subscription (cancel-at-cycle-end).
// Access continues until subscriptionEndsAt regardless — this stops the NEXT
// charge, it never revokes current access. Idempotent: cancelling an
// already-cancelled subscription just returns the current state.
//
// Shared by the user's own Cancel button (POST /api/billing/cancel) and the
// admin account controls, so the trial special case below can't diverge.
export async function cancelSubscriptionForUser(
  userId: string,
  reason: "user_requested" | "admin_requested",
): Promise<CancelSubscriptionResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { subscriptionEndsAt: true, razorpaySubscriptionId: true, subscriptionCancelledAt: true, trialEndsAt: true, paymentFailedAt: true },
  });
  if (!user) return { ok: false, status: 404, error: "User not found" };

  const hasActivePlan = !!user.subscriptionEndsAt && user.subscriptionEndsAt > new Date();
  if (!hasActivePlan) return { ok: false, status: 400, error: "No active subscription to cancel" };

  if (user.subscriptionCancelledAt) {
    return { ok: true, subscriptionCancelledAt: user.subscriptionCancelledAt, subscriptionEndsAt: user.subscriptionEndsAt };
  }

  // Recurring (Razorpay Subscriptions) plans need an explicit API call to stop
  // the next auto-charge. Legacy prepaid terms (no razorpaySubscriptionId)
  // never auto-charge — the term just lapses at subscriptionEndsAt via the
  // refill-credits cron — so there's nothing to call Razorpay for; marking
  // subscriptionCancelledAt below is purely informational for those.
  // Inside the trial the subscription is still `authenticated` — its
  // first billing cycle hasn't begun — and Razorpay REFUSES cancel-at-cycle-end
  // for it. Cancel it outright instead: nothing has been charged, nothing ever
  // will be, and Pro access still runs to the trial's end (subscriptionEndsAt).
  // Before this, cancelling a trial failed, and the customer was billed on day
  // 7 despite the checkout promise of "Cancel any time before it ends".
  const inTrial = !!user.trialEndsAt && user.trialEndsAt > new Date();
  // A charge that is failing right now (pending / halted): the current cycle
  // is unpaid, and cancel-at-cycle-end leaves Razorpay retrying it for days.
  // On 2026-11-27 a customer cancelled two minutes after their first charge
  // failed and was retried twice more, with a "payment failed" email, before
  // the subscription halted. Cancel it outright: nothing is owed, and access
  // still runs to subscriptionEndsAt as below.
  const chargeFailing = !!user.paymentFailedAt;
  const cancelNow = inTrial || chargeFailing;

  if (user.razorpaySubscriptionId) {
    try {
      await razorpay.subscriptions.cancel(user.razorpaySubscriptionId, !cancelNow);
    } catch (e) {
      logger.error("billing/cancel", `Razorpay cancel failed for sub ${user.razorpaySubscriptionId}`, e);
      return { ok: false, status: 502, error: "Couldn't reach the payment provider — please try again." };
    }
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { subscriptionCancelledAt: new Date() },
    select: { subscriptionCancelledAt: true, subscriptionEndsAt: true, email: true, name: true },
  });

  if (user.razorpaySubscriptionId) {
    await prisma.subscriptionEvent.create({
      data: {
        userId, subscriptionId: user.razorpaySubscriptionId, type: "cancelled",
        reason: inTrial ? `${reason}_trial` : reason,
      },
    }).catch(() => {});
  }

  // Cancelling produced no confirmation of any kind before — no email, no
  // in-app record — so a user had nothing to show for the request and no
  // reassurance about how long their access lasts.
  sendSubscriptionCancelledEmail(
    updated.email,
    greetingName(updated.name),
    updated.subscriptionEndsAt,
  ).catch((e) => logger.error("billing/cancel", `cancellation email failed for ${userId}`, e));

  return { ok: true, subscriptionCancelledAt: updated.subscriptionCancelledAt, subscriptionEndsAt: updated.subscriptionEndsAt };
}

/**
 * Ends a plan NOW because the charge that paid for it was refunded in full.
 * Unlike cancelSubscriptionForUser (stop renewing, keep access to period end),
 * a refunded customer has been given their money back, so the access goes too.
 *
 * Only acts when `planId` is still the user's current plan and the refunded
 * purchase is their latest charge for it — refunding an old month's charge of a
 * plan they have since renewed or switched away from leaves today's plan alone.
 * Returns whether a plan was ended. Never throws: the refund is already
 * recorded, so a Razorpay failure is logged for an admin to finish by hand.
 */
export async function endSubscriptionAfterRefund(userId: string, planId: string, purchaseId: string): Promise<boolean> {
  try {
    const [user, latest] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { planId: true, razorpaySubscriptionId: true, subscriptionEndsAt: true } }),
      prisma.purchase.findFirst({ where: { userId, planId }, orderBy: { createdAt: "desc" }, select: { id: true } }),
    ]);
    if (!user || user.planId !== planId || latest?.id !== purchaseId) return false;
    if (!user.subscriptionEndsAt || user.subscriptionEndsAt <= new Date()) return false;

    if (user.razorpaySubscriptionId) {
      try {
        // false = cancel immediately, not at cycle end: no further charge.
        await razorpay.subscriptions.cancel(user.razorpaySubscriptionId, false);
      } catch (e) {
        logger.error("billing/refund", `Razorpay cancel after refund failed for sub ${user.razorpaySubscriptionId} — cancel it in the dashboard`, e);
      }
    }

    // Ending the term now drops the tier to free at once (effectivePlan) and,
    // with nextRefillAt cleared, stops the monthly refill. The Razorpay link
    // stays, so the refill cron's lapse step still cancels the mandate if the
    // call above failed.
    const now = new Date();
    await prisma.user.update({
      where: { id: userId },
      data: { subscriptionEndsAt: now, subscriptionCancelledAt: now, nextRefillAt: null },
    });
    if (user.razorpaySubscriptionId) {
      await prisma.subscriptionEvent.create({
        data: { userId, subscriptionId: user.razorpaySubscriptionId, type: "cancelled", reason: "refunded" },
      }).catch(() => {});
    }
    return true;
  } catch (e) {
    logger.error("billing/refund", `could not end the plan after refunding ${purchaseId}`, e);
    return false;
  }
}
