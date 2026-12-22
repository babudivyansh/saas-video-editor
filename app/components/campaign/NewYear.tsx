"use client";

// New Year Sale 2026 (lib/campaigns/new-year.ts): the live hook every surface
// keys off, plus its site ticker, dashboard strip and /pricing box. Dark
// emerald system, lime accent — no campaign palette.
//
// Shown only while the window is open AND the Razorpay offer id is set, the
// same rule checkout uses, so no banner promises a discount checkout doesn't
// take. `?nyPreview=live` shows it early — in dev for anyone, on prod for
// signed-in ADMINS only; `?nyPreview=off` clears it. Display only.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useOptionalAuthUser } from "@/app/components/AuthContext";
import { useBillingOverlay } from "@/app/components/billing/BillingOverlayContext";
import { NEW_YEAR, isNewYearOfferLive } from "@/lib/campaigns/new-year";
import { Marquee, useDismissed } from "./DiwaliDecor";

export function useNewYearLive(): boolean {
  const [now, setNow] = useState(() => Date.now());
  const [previewRequested, setPreviewRequested] = useState(false);
  const user = useOptionalAuthUser();
  useEffect(() => {
    const KEY = "clipiro:ny26:preview";
    const flag = new URLSearchParams(window.location.search).get("nyPreview");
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
  return (previewRequested && previewAllowed) || isNewYearOfferLive(now);
}

export const NY_COPY = {
  badge: "New Year Sale",
  headline: `${NEW_YEAR.totalPct}% off a full year of Clipiro`,
  detail: `Extra ${NEW_YEAR.extraPct}% off yearly plans, on top of the ${NEW_YEAR.yearlyPct}% yearly saving`,
  ends: `Ends ${NEW_YEAR.endLabel}`,
  ticker: [
    `New Year Sale: ${NEW_YEAR.totalPct}% off a full year of Clipiro`,
    `Extra ${NEW_YEAR.extraPct}% off every yearly plan`,
    `Applied automatically · ends ${NEW_YEAR.endLabel}`,
  ],
} as const;

const arrow = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
const cross = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

/** Thin bar at the top of public pages (SiteLaunchTicker). 40px, like the others. */
export function NewYearTicker({ onDismiss }: { onDismiss: () => void }) {
  const row = [...NY_COPY.ticker, ...NY_COPY.ticker, ...NY_COPY.ticker];
  return (
    <div role="region" aria-label="New Year offer" className="relative flex h-10 items-center border-b border-line bg-surface-1 font-sans">
      <style>{`html{scroll-padding-top:40px}`}</style>
      <span className="flex h-full shrink-0 items-center bg-primary px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-on-primary">
        2027 · {NEW_YEAR.totalPct}% off
      </span>
      <Marquee duration={40} className="min-w-0 flex-1">
        {row.map((t, i) => (
          <div key={i} className="flex items-center gap-3 whitespace-nowrap pl-3 text-[13px] font-semibold sm:text-sm">
            <span className={i % NY_COPY.ticker.length === 0 ? "text-fg" : "text-fg-muted"}>{t}</span>
            <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary" />
          </div>
        ))}
      </Marquee>
      <span className="sr-only">{NY_COPY.ticker.join(". ")}.</span>
      <Link
        href="/pricing?billing=yearly#plans"
        className="hidden h-full shrink-0 items-center gap-1.5 bg-gradient-to-r from-transparent to-surface-1 to-30% pl-10 pr-2 text-sm font-bold text-primary no-underline hover:text-primary-hover sm:flex"
      >
        See the offer
        {arrow}
      </Link>
      <button type="button" onClick={onDismiss} aria-label="Hide announcement" className="flex h-[34px] w-10 shrink-0 items-center justify-center text-fg-muted hover:text-fg">
        {cross}
      </button>
    </div>
  );
}

/** Dismissible strip across the top of the dashboard (DashboardOfferStrip). */
export function NewYearStrip() {
  const [dismissed, dismiss] = useDismissed("clipiro:ny26:dash-strip");
  const { openBilling } = useBillingOverlay();
  if (dismissed) return null;
  const items = [
    { text: NY_COPY.headline, cls: "font-bold text-fg" },
    { text: NY_COPY.detail, cls: "" },
    { text: "Applied automatically · no code needed", cls: "" },
    { text: NY_COPY.ends, cls: "font-bold text-fg" },
  ];
  const row = [...items, ...items, ...items];
  return (
    <div role="region" aria-label="New Year offer" className="relative flex h-12 shrink-0 items-center overflow-hidden border-b border-line bg-surface-1 font-sans">
      <div className="relative z-[1] flex h-full items-center bg-primary pl-4 pr-3 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-on-primary whitespace-nowrap sm:pl-5">
        <span className="hidden sm:inline">{NY_COPY.badge}</span>
        <span className="sm:hidden">2027</span>
      </div>
      <Marquee duration={40} className="min-w-0 flex-1">
        {row.map((t, i) => (
          <div key={i} className="flex items-center gap-3.5 whitespace-nowrap pl-3.5 text-sm text-fg-muted">
            <span className={t.cls}>{t.text}</span>
            <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary" />
          </div>
        ))}
      </Marquee>
      <span className="sr-only">{NY_COPY.headline}. {NY_COPY.detail}. {NY_COPY.ends}.</span>
      <button
        type="button"
        onClick={() => openBilling({ view: "plans" })}
        className="relative z-[1] ml-3 flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-primary px-3.5 text-[13px] font-bold text-on-primary transition-colors hover:bg-primary-hover"
      >
        <span className="hidden sm:inline">See yearly plans</span>
        <span className="sm:hidden">Offer</span>
      </button>
      <button type="button" onClick={dismiss} aria-label="Dismiss offer" className="relative z-[1] mx-0.5 flex h-11 w-11 shrink-0 items-center justify-center text-fg-muted hover:text-fg">
        {cross}
      </button>
    </div>
  );
}

/** Box above the plan cards on /pricing. Its button switches the page to yearly. */
export function NewYearPricingBox({ term, onTerm, currency }: { term: number; onTerm: (t: number) => void; currency: "INR" | "USD" }) {
  const live = useNewYearLive();
  if (!live) return null;
  const yearly = term === 12;
  return (
    <section aria-label="New Year offer" className="mx-auto mt-8 w-full max-w-[80rem] px-4 md:px-10">
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface-1 px-5 py-5 font-sans sm:flex-row sm:items-center sm:gap-6 sm:px-7">
        <div className="flex shrink-0 items-baseline gap-2">
          <span className="text-[44px] font-extrabold leading-none tracking-[-0.04em] text-primary">{NEW_YEAR.totalPct}%</span>
          <span className="text-lg font-bold text-fg">off</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="m-0 text-[17px] font-bold text-fg">New Year Sale: a full year of Clipiro for {NEW_YEAR.totalPct}% less than paying monthly</p>
          <p className="m-0 text-sm text-fg-muted">
            {currency === "INR"
              ? `${NY_COPY.detail}. Applied automatically at checkout · ${NY_COPY.ends.toLowerCase()}.`
              : `The extra ${NEW_YEAR.extraPct}% applies to yearly plans paid in INR. ${NY_COPY.ends}.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onTerm(12);
            document.getElementById("plans")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className={`h-11 shrink-0 rounded-xl px-5 text-sm font-bold transition-colors ${yearly ? "bg-surface-3 text-fg" : "bg-primary text-on-primary hover:bg-primary-hover"}`}
        >
          {yearly ? "Showing yearly prices" : "See yearly prices"}
        </button>
      </div>
    </section>
  );
}
