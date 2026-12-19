"use client";

import { useState, useCallback } from "react";
import { useAuth } from "@/app/components/AuthContext";
import { loadRazorpayScript } from "@/lib/razorpay";
import { trackFunnel } from "@/app/components/billing/trackFunnel";
import type { UpgradePlacement } from "@/lib/conversion";
import { trackMeta } from "@/app/components/analytics/meta";
import { minorToMajor } from "@/lib/meta-pixel";

// Razorpay attaches its constructor to window once the checkout script loads.
// Why a trial was refused after the mandate was approved. The subscription is
// cancelled immediately in every case, so nothing is ever charged.
const TRIAL_REJECTED: Record<string, string> = {
  "instrument-used": "This card or UPI ID has already been used for a free trial, so no trial was started and you haven't been charged. You can subscribe without the trial from the pricing page.",
  "trial-used": "You've already had your free trial, so no trial was started and you haven't been charged. You can subscribe without the trial from the pricing page.",
  "has-purchased": "The free trial is for first-time customers, so no trial was started and you haven't been charged. You can subscribe without the trial from the pricing page.",
  "active-plan": "You already have an active plan, so no trial was started and you haven't been charged.",
};

// Razorpay's error when a card can't register a recurring mandate: the card has
// no 3D Secure / e-mandate enrolment (common on Indian debit cards). Seen in
// prod on 2026-12-03: one customer tried the trial 7 times and failed 3 times
// on "card_not_enrolled" before giving up. UPI Autopay doesn't have this limit.
export function isCardMandateFailure(reason: string | undefined): boolean {
  return !!reason && /card_not_enrolled|3d ?secure|emandate|e-mandate|card_declined_for_recurring|recurring_not_supported/i.test(reason);
}

export const CARD_MANDATE_HELP =
  "Your card can't be set up for automatic payments (many Indian cards need 3D Secure turned on for this). Nothing was charged. Try again and choose UPI: UPI Autopay works with any UPI app.";

/** Razorpay Checkout display config that lists UPI first. UPI Autopay is the
 *  mandate most Indian customers can actually set up; cards and the rest stay
 *  available below it. INR only: UPI isn't offered on USD checkouts. */
export const UPI_FIRST_DISPLAY = {
  display: {
    blocks: {
      upi: { name: "Pay with UPI (recommended)", instruments: [{ method: "upi" }] },
    },
    sequence: ["block.upi"],
    preferences: { show_default_blocks: true },
  },
} as const;

interface RazorpaySuccess {
  razorpay_payment_id: string;
  /** Present for one-time orders. */
  razorpay_order_id?: string;
  /** Present for subscriptions (incl. the ₹5 trial authorisation). */
  razorpay_subscription_id?: string;
  razorpay_signature: string;
}
declare global {
  interface Window {
    Razorpay: new (options: Record<string, unknown>) => {
      open(): void;
      on?(event: "payment.failed", cb: (resp: { error?: { code?: string; description?: string; reason?: string } }) => void): void;
    };
  }
}

export interface StartCheckoutArgs {
  /** Base plan or pack slug. */
  planId: string;
  /** Optional pack slugs to bundle into the same payment. */
  addonIds?: string[];
  /** Optional coupon code applied to the order total at checkout. */
  couponCode?: string;
  /** Request the Pro trial (server validates eligibility/tier). */
  trial?: boolean;
  /** Checkout currency; defaults server-side to INR. */
  currency?: "INR" | "USD";
  /** Defer a new subscription's start to the caller's current
   *  subscriptionEndsAt instead of billing today — set only from the billing
   *  dunning banner's "View plans", where the customer already paid for time
   *  still remaining. Server-validated/recomputed, never trusted as-is. */
  resumeFromPeriodEnd?: boolean;
  /** Which upgrade offer led here, for the paywall funnel (lib/conversion.ts). */
  placement?: UpgradePlacement;
  /** Fired from the Razorpay success handler (e.g. refreshUser + toast, or a redirect). */
  onSuccess?: () => void;
  /** Surface a checkout error. Defaults to window.alert. */
  onError?: (message: string) => void;
}

type CheckoutResponse =
  | { mode: "order"; orderId: string; amount: number; currency: string; keyId: string; packName: string; credits: number }
  | {
      mode: "subscription"; subscriptionId: string; keyId: string; packName: string; credits: number; trial: boolean;
      /** First charge in minor units (0 for a trial) — the Pixel's Purchase value. */
      amount?: number; currency?: string;
    };

export interface UseRazorpayCheckout {
  startCheckout: (args: StartCheckoutArgs) => Promise<void>;
  /** True from script load until the Razorpay modal is opened, succeeds, or is dismissed. */
  loading: boolean;
  /** The planId currently in flight — lets callers show a per-card spinner. */
  activeId: string | null;
}

/**
 * Single source of truth for the Razorpay top-up / checkout flow. Replaces the
 * logic previously duplicated in the pricing, billing, and profile pages.
 *
 * The in-flight state is cleared only by the Razorpay `handler` (success) and
 * `modal.ondismiss` callbacks — never in a `finally` right after `open()`, which
 * would clear the spinner before the modal even closes.
 */
export function useRazorpayCheckout(): UseRazorpayCheckout {
  const { user, token } = useAuth();
  const [activeId, setActiveId] = useState<string | null>(null);

  const startCheckout = useCallback(
    async ({ planId, addonIds = [], couponCode, trial, currency, resumeFromPeriodEnd, placement = "other", onSuccess, onError }: StartCheckoutArgs) => {
      const fail = (message: string) => (onError ? onError(message) : alert(message));
      if (!user || !token) {
        fail("Please sign in to continue.");
        return;
      }

      setActiveId(planId);
      let opened = false;
      try {
        const ok = await loadRazorpayScript();
        if (!ok) {
          fail("Failed to load Razorpay. Please check your internet connection.");
          return;
        }

        const res = await fetch("/api/billing/checkout", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ planId, addonIds, couponCode, trial, currency, resumeFromPeriodEnd, placement }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          fail(err.error ?? "Checkout failed. Please try again.");
          return;
        }

        const data = (await res.json()) as CheckoutResponse;
        const inr = currency !== "USD";
        // Set when an attempt in this modal failed because the card can't hold
        // a mandate; shown as a "use UPI" hint if they close without paying.
        let cardMandateFailed = false;
        const pixelValue =
          typeof data.amount === "number" && data.currency
            ? { value: minorToMajor(data.amount), currency: data.currency }
            : {};
        trackMeta("InitiateCheckout", { ...pixelValue, content_ids: [planId], content_name: data.packName });

        const rzp = new window.Razorpay({
          key: data.keyId,
          name: "Clipiro",
          description: data.packName,
          prefill: { email: user.email },
          theme: { color: "#2563eb" },
          ...(data.mode === "order"
            ? { amount: data.amount, currency: data.currency, order_id: data.orderId }
            : { subscription_id: data.subscriptionId, recurring: 1 }),
          ...(data.mode === "subscription" && inr ? { config: UPI_FIRST_DISPLAY } : {}),
          handler: async (response: RazorpaySuccess) => {
            let rejection: string | null = null;
            // One-time orders are verified and fulfilled here. A subscription
            // is verified too: for a free trial this starts the trial at once
            // (/api/billing/verify-subscription), instead of depending solely
            // on the subscription.authenticated webhook — which, misconfigured
            // or late, left a customer who had authorised the mandate with
            // nothing. Paid subscriptions are still granted by the webhooks.
            try {
              if (data.mode === "subscription" && response.razorpay_subscription_id) {
                const res = await fetch("/api/billing/verify-subscription", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                  body: JSON.stringify({
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_subscription_id: response.razorpay_subscription_id,
                    razorpay_signature: response.razorpay_signature,
                  }),
                });
                const result = (await res.json().catch(() => null)) as { status?: string; reason?: string } | null;
                if (result?.status === "rejected") {
                  rejection = TRIAL_REJECTED[result.reason ?? ""] ?? "Your free trial couldn't be started, and you haven't been charged.";
                }
              }
              if (data.mode === "order") {
                await fetch("/api/billing/verify", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                  body: JSON.stringify({
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_signature: response.razorpay_signature,
                  }),
                });
              }
            } catch {
              // Payment succeeded but verification call failed — the webhook is
              // the backup. onSuccess still fires; credits/plan arrive shortly.
            } finally {
              setActiveId(null);
              if (rejection) fail(rejection);
              else {
                // Same event id (the payment id) the verify route sends to
                // Meta server-side, so the sale is counted once.
                const isTrial = data.mode === "subscription" && data.trial;
                trackMeta(isTrial ? "StartTrial" : "Purchase", { ...pixelValue, content_ids: [planId] }, response.razorpay_payment_id);
                onSuccess?.();
              }
            }
          },
          modal: {
            ondismiss: () => {
              setActiveId(null);
              // Closed without paying (a successful payment calls handler instead).
              trackFunnel({ type: "checkout", stage: "dismissed", plan: planId, placement, trial: !!trial });
              if (cardMandateFailed && inr) fail(CARD_MANDATE_HELP);
            },
          },
        });

        // A declined card, a UPI timeout, a mandate the bank refused. Razorpay
        // lets the customer retry in the same modal, so this can fire more
        // than once before a success or a dismiss.
        rzp.on?.("payment.failed", (resp) => {
          const err = resp?.error;
          const reason = [err?.code, err?.reason, err?.description].filter(Boolean).join(": ").slice(0, 200) || undefined;
          trackFunnel({ type: "checkout", stage: "failed", plan: planId, placement, trial: !!trial, reason });
          if (data.mode === "subscription" && isCardMandateFailure(reason)) cardMandateFailed = true;
        });

        rzp.open();
        opened = true;
      } finally {
        // Only reset here if the modal never opened (error path); otherwise the
        // handler / ondismiss callbacks own the reset.
        if (!opened) setActiveId(null);
      }
    },
    [user, token],
  );

  return { startCheckout, loading: activeId !== null, activeId };
}
