"use client";

// Shared client pieces for the 2× Clip Minutes sales (Black Friday, Christmas) (lib/campaigns/
// black-friday.ts): the live-window hook every surface keys off, the "2×" tag,
// and the copy, worded once. Dark emerald system only — no campaign palette.

import { useEffect, useState } from "react";
import { useOptionalAuthUser } from "@/app/components/AuthContext";
import { bfPackBonus, bfPlanBonus, blackFridayPhase, currentMinutesSale, hasRunningPaidPlan, type BlackFridayPhase } from "@/lib/campaigns/black-friday";

/** Campaign phase, re-checked every 30s so a page left open across the
 *  opening (or the close on 30 Nov) switches by itself.
 *
 *  `?bfPreview=live` shows the sale early — in dev for anyone, and on prod for
 *  signed-in ADMINS only. The flag sticks for the tab (sessionStorage) so an
 *  admin can click around the site; `?bfPreview=off` clears it. Display only:
 *  checkout and fulfilment still judge the real window, so a purchase made
 *  in preview before the sale opens gets no bonus. */
export function useBlackFridayPhase(): BlackFridayPhase {
  const [now, setNow] = useState(() => Date.now());
  const [previewRequested, setPreviewRequested] = useState(false);
  const user = useOptionalAuthUser();
  useEffect(() => {
    const KEY = "clipiro:bf26:preview";
    const flag = new URLSearchParams(window.location.search).get("bfPreview");
    try {
      if (flag === "live") window.sessionStorage.setItem(KEY, "1");
      if (flag === "off") window.sessionStorage.removeItem(KEY);
      setPreviewRequested(flag === "live" || (flag !== "off" && window.sessionStorage.getItem(KEY) === "1"));
    } catch {
      setPreviewRequested(flag === "live");
    }
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const previewAllowed = process.env.NODE_ENV !== "production" || user?.role === "ADMIN";
  return previewRequested && previewAllowed ? "live" : blackFridayPhase(now);
}

export function useBlackFridayLive(): boolean {
  return useBlackFridayPhase() === "live";
}

/** Whether a viewer would get the first-month plan bonus if they subscribed
 *  now. Signed-out visitors and trialists: yes. A running paid plan: no
 *  (an upgrade isn't a new subscription). Mirrors bfPlanBonusAppliesAtCheckout. */
export function bfPlanEligibleFor(user: { subscriptionEndsAt?: string | null; trialEndsAt?: string | null } | null | undefined): boolean {
  if (!user) return true;
  return !hasRunningPaidPlan({
    subscriptionEndsAt: user.subscriptionEndsAt ? new Date(user.subscriptionEndsAt) : null,
    trialEndsAt: user.trialEndsAt ? new Date(user.trialEndsAt) : null,
  });
}

/** The copy for the 2× minutes sale being shown (Black Friday or Christmas,
 *  lib/campaigns/black-friday.ts). Getters, so the name and end date follow
 *  the clock: the live sale, or in an admin preview the next one. */
export const BF_COPY = {
  get label() { return currentMinutesSale().label; },
  get packTag() { return `2× ${currentMinutesSale().label}`; },
  // Only Clip Minutes double; credits do not, so the tag says which.
  planTag: "2× minutes, month 1",
  get ticker() { const s = currentMinutesSale(); return `${s.label}: 2× Clip Minutes on every pack and plan · ends ${s.endLabel}`; },
  get packs() { return `Packs are 2× until ${currentMinutesSale().endLabel}`; },
  get trial() { return `Subscribe before ${currentMinutesSale().endLabel} and your first month's minutes are doubled`; },
  get endLabel() { return currentMinutesSale().endLabel; },
  /** "800 Clip Minutes in month 1, then 400/mo" */
  monthOne: (monthlyMinutes: number) =>
    `${(monthlyMinutes + bfPlanBonus(monthlyMinutes)).toLocaleString("en-IN")} Clip Minutes in month 1, then ${monthlyMinutes.toLocaleString("en-IN")}/mo`,
  packTotal: (packMinutes: number) => packMinutes + bfPackBonus(packMinutes),
};

/** Small "2× …" pill. Lime on near-black, the system's accent. */
export function BfTag({ children = BF_COPY.packTag, className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full bg-tint-emerald px-2 py-0.5 font-mono text-[10px] font-semibold uppercase leading-[14px] tracking-[0.08em] text-success ${className}`}
    >
      {children}
    </span>
  );
}
