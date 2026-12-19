// Used by app/api/cron/subscription-reminder (route files may only export handlers).

/**
 * Which plan-end email, if any, a subscriber gets at 7, 3 and 1 days out.
 *
 * - A plan that renews by itself (a live mandate, not cancelled) gets none —
 *   unless the bank must approve the renewal (a yearly plan over RBI's
 *   ₹15,000 limit), and then a "renews, approve it" email, not "expires".
 * - A trial gets none: trial-ending (section 5) is its notice.
 * - Everything else (cancelled, prepaid term) gets "expiring".
 *
 * Until 2026-12 every subscriber got "Your plan expires … what you'll lose …
 * Renew", trialists and auto-renewing customers included; the only trial and
 * the only paying customer of that month both got it before cancelling or
 * failing renewal.
 */
export function planEndEmailKind(
  u: { razorpaySubscriptionId: string | null; subscriptionCancelledAt: Date | null; trialEndsAt: Date | null },
  needsApproval: boolean,
  now: Date,
): "expiring" | "renewing" | null {
  if (u.trialEndsAt && u.trialEndsAt > now) return null;
  const autoRenews = !!u.razorpaySubscriptionId && !u.subscriptionCancelledAt;
  if (autoRenews) return needsApproval ? "renewing" : null;
  return "expiring";
}
