// New Year Sale 2026 — one source of truth for the dates, the copy numbers and
// whether the extra yearly discount is really applied.
//
// From 27 Dec 2026 00:00 IST (when the Christmas Sale hands over, see
// lib/campaigns/black-friday.ts) until the end of 5 Jan 2027 IST, every NEW
// yearly INR subscription gets an extra 20% off its first payment, on top of
// the ~25% yearly saving already in the plan price: 0.75 × 0.8 = 40% less than
// twelve monthly payments.
//
// How the 20% is charged: plans are Razorpay Subscriptions, which take no
// coupons, so the discount is a Razorpay *Offer* created in the Razorpay
// dashboard and attached with `offer_id` at subscription create
// (api/billing/checkout), exactly like the Diwali offer (lib/campaigns/diwali.ts).
// "NY26" is only a display name; there is nothing to type.
//
// Until NEXT_PUBLIC_RAZORPAY_NY26_OFFER_ID is set (and the app rebuilt — it is
// inlined at build time) nothing claims or applies the discount: no banner,
// no checkout line, full price. A missing offer can never produce a promise
// that checkout doesn't keep.

export const NEW_YEAR = {
  /** 27 Dec 2026, 00:00 IST. */
  startsAt: Date.parse("2026-12-27T00:00:00+05:30"),
  /** 5 Jan 2027, 23:59:59 IST. */
  endsAt: Date.parse("2027-01-05T23:59:59+05:30"),
  /** Extra discount on a yearly plan's first payment, percent. */
  extraPct: 20,
  /** The standing yearly saving the copy refers to. */
  yearlyPct: 25,
  /** Combined saving against paying monthly: 1 − 0.75 × 0.8. */
  totalPct: 40,
  code: "NY26",
  label: "New Year Sale",
  endLabel: "5 Jan",
  endLabelLong: "5 Jan 2027, 11:59 PM IST",
} as const;

export type NewYearPhase = "before" | "live" | "over";

export function newYearPhase(now: number = Date.now()): NewYearPhase {
  if (now < NEW_YEAR.startsAt) return "before";
  if (now <= NEW_YEAR.endsAt) return "live";
  return "over";
}

/** The Razorpay Offer id, or null when the discount isn't configured. */
export function newYearOfferId(): string | null {
  // Literal property access so Next inlines it into client bundles.
  const id = process.env.NEXT_PUBLIC_RAZORPAY_NY26_OFFER_ID?.trim();
  return id ? id : null;
}

/** True while the extra yearly discount is both in its window and configured. */
export function isNewYearOfferLive(now: number = Date.now()): boolean {
  return newYearPhase(now) === "live" && newYearOfferId() !== null;
}

export interface NewYearEligibilityArgs {
  intervalMonths: number;
  currency: "INR" | "USD";
  trial: boolean;
}

/** Whether a checkout of this shape gets the offer right now: yearly, INR
 *  (the Razorpay offer is set up in INR), and not a free trial. */
export function newYearOfferApplies(args: NewYearEligibilityArgs, now: number = Date.now()): boolean {
  return isNewYearOfferLive(now) && args.intervalMonths === 12 && args.currency === "INR" && !args.trial;
}

/** The offer id to send on Razorpay subscription create, or undefined. */
export function newYearOfferFor(args: NewYearEligibilityArgs, now: number = Date.now()): string | undefined {
  return newYearOfferApplies(args, now) ? (newYearOfferId() ?? undefined) : undefined;
}

/** The discount shown in the checkout summary, in minor units. */
export function newYearDiscountMinor(priceMinor: number): number {
  return Math.round((priceMinor * NEW_YEAR.extraPct) / 100);
}
