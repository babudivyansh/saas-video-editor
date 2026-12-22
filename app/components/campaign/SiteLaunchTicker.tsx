"use client";

// Thin launch ticker at the very top of every public page (mockup 2). Lives
// inside SiteNavbar's sticky header, so it stays pinned with the nav. The
// navbar reads `useSiteTicker()` to push its fixed menus below it.

import Link from "next/link";
import { DIWALI } from "@/lib/campaigns/diwali";
import { Diya, Marquee, OFFER_COPY, Toran, useDiwaliOffers, useDiwaliPhase, useDismissed } from "./DiwaliDecor";
import { BF_COPY, useBlackFridayLive } from "./BlackFriday";
import { NewYearTicker, useNewYearLive } from "./NewYear";
import { AUTOPILOT } from "@/lib/campaigns/autopilot";

/** Height the ticker adds to the header, px. Keep in sync with the markup. */
export const SITE_TICKER_HEIGHT = 40;

const DISMISS_KEY = "clipiro:diwali26:site-ticker";
const BF_DISMISS_KEY = "clipiro:minutes-sale:site-ticker";
// Its own key per stage, so people who closed "Coming soon" still see "New" at launch.
const AUTOPILOT_DISMISS_KEY = AUTOPILOT.live ? "clipiro:autopilot-live:site-ticker" : "clipiro:autopilot-soon:site-ticker";

export function useSiteTicker(): { visible: boolean; dismiss: () => void } {
  const { phase } = useDiwaliPhase();
  // Black Friday 2026 (24 Nov 5 PM - 30 Nov IST) reuses this bar, with its own dismissal.
  const bfLive = useBlackFridayLive();
  const [bfDismissed, bfDismiss] = useDismissed(BF_DISMISS_KEY, "session", false);
  // Rendered in the server HTML (starts not-dismissed): if it only appeared
  // after hydration, the header grew 40px under the reader, and an anchor
  // clicked before that landed its heading under the header (blog e2e).
  // A visitor who closed it sees it once more for a moment on the next page.
  const [dismissed, dismiss] = useDismissed(DISMISS_KEY, "session", false);
  // Between seasonal offers the bar announces Clipiro Autopilot (Coming soon, then New).
  const [apDismissed, apDismiss] = useDismissed(AUTOPILOT_DISMISS_KEY, "session", false);
  // New Year Sale (27 Dec - 5 Jan IST), its own dismissal.
  const nyLive = useNewYearLive();
  const [nyDismissed, nyDismiss] = useDismissed("clipiro:ny26:site-ticker", "session", false);
  if (bfLive) return { visible: !bfDismissed, dismiss: bfDismiss };
  if (nyLive) return { visible: !nyDismissed, dismiss: nyDismiss };
  if (phase === "over") return { visible: !apDismissed, dismiss: apDismiss };
  return { visible: !dismissed, dismiss };
}

/** Clipiro Autopilot (Auto Edit): "Coming soon" before launch, "New" after. Dark emerald, one line. */
function AutopilotTicker({ onDismiss }: { onDismiss: () => void }) {
  const row = [...AUTOPILOT.ticker, ...AUTOPILOT.ticker, ...AUTOPILOT.ticker, ...AUTOPILOT.ticker];
  return (
    <div role="region" aria-label={`${AUTOPILOT.fullName} announcement`} className="relative flex h-10 items-center border-b border-line bg-surface-1 font-sans">
      <style>{`html{scroll-padding-top:${SITE_TICKER_HEIGHT}px}`}</style>
      <span className="flex h-full shrink-0 items-center bg-primary px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-on-primary">
        {AUTOPILOT.badge}
      </span>
      <Marquee duration={40} className="min-w-0 flex-1">
        {row.map((t, i) => (
          <div key={i} className="flex items-center gap-3 whitespace-nowrap pl-3 text-[13px] font-semibold sm:text-sm">
            <span className={i % AUTOPILOT.ticker.length === 0 ? "text-fg" : "text-fg-muted"}>{t}</span>
            <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary" />
          </div>
        ))}
      </Marquee>
      <span className="sr-only">{AUTOPILOT.ticker.join(". ")}.</span>
      <Link
        href={AUTOPILOT.href}
        className="hidden h-full shrink-0 items-center gap-1.5 bg-gradient-to-r from-transparent to-surface-1 to-30% pl-10 pr-2 text-sm font-bold text-primary no-underline hover:text-primary-hover sm:flex"
      >
        {AUTOPILOT.live ? AUTOPILOT.cta : "Take a look"}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </Link>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Hide announcement"
        className="flex h-[34px] w-10 shrink-0 items-center justify-center text-fg-muted hover:text-fg"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}

/** Black Friday 2026 variant: same bar, dark emerald system, one line. */
function BlackFridayTicker({ onDismiss }: { onDismiss: () => void }) {
  const items = [BF_COPY.ticker, "Applied automatically · no code needed"];
  const row = [...items, ...items, ...items, ...items];
  return (
    <div role="region" aria-label={`${BF_COPY.label} offer`} className="relative flex h-10 items-center border-b border-line bg-surface-1 font-sans">
      <style>{`html{scroll-padding-top:${SITE_TICKER_HEIGHT}px}`}</style>
      <span className="flex h-full shrink-0 items-center bg-primary px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-on-primary">
        2× {BF_COPY.label}
      </span>
      <Marquee duration={40} className="min-w-0 flex-1">
        {row.map((t, i) => (
          <div key={i} className="flex items-center gap-3 whitespace-nowrap pl-3 text-[13px] font-semibold sm:text-sm">
            <span className={i % 2 === 0 ? "text-fg" : "text-fg-muted"}>{t}</span>
            <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary" />
          </div>
        ))}
      </Marquee>
      <span className="sr-only">{BF_COPY.ticker}.</span>
      <Link
        href="/pricing#plans"
        className="hidden h-full shrink-0 items-center gap-1.5 bg-gradient-to-r from-transparent to-surface-1 to-30% pl-10 pr-2 text-sm font-bold text-primary no-underline hover:text-primary-hover sm:flex"
      >
        See the offer
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </Link>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Hide announcement"
        className="flex h-[34px] w-10 shrink-0 items-center justify-center text-fg-muted hover:text-fg"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}

export default function SiteLaunchTicker({ onDismiss }: { onDismiss: () => void }) {
  const bfLive = useBlackFridayLive();
  const nyLive = useNewYearLive();
  const { phase } = useDiwaliPhase();
  if (bfLive) return <BlackFridayTicker onDismiss={onDismiss} />;
  if (nyLive) return <NewYearTicker onDismiss={onDismiss} />;
  if (phase === "over") return <AutopilotTicker onDismiss={onDismiss} />;
  return <DiwaliTicker onDismiss={onDismiss} />;
}

function DiwaliTicker({ onDismiss }: { onDismiss: () => void }) {
  const { phase, monthly, yearly, any } = useDiwaliOffers();

  const gold = "font-extrabold uppercase tracking-[0.05em] text-[#ffd23f]";
  const items: { text: string; cls: string }[] = [
    { text: phase === "live" ? "Clipiro is live" : `Launching ${DIWALI.launchLabel}`, cls: gold },
    ...(any ? [{ text: "Diwali Launch Offer", cls: gold }] : []),
    ...(monthly ? [{ text: OFFER_COPY.monthly, cls: "" }] : []),
    ...(yearly ? [{ text: OFFER_COPY.yearly, cls: "" }] : []),
    ...(any ? [{ text: `No code needed · ends ${DIWALI.endLabel}`, cls: "" }] : []),
    { text: "Happy Diwali from Clipiro", cls: "" },
  ];
  const row = [...items, ...items, ...items];

  return (
    <div role="region" aria-label="Launch announcement" className="relative flex h-10 flex-col bg-[#0d0a04] font-sans">
      {/* Anchor targets (blog TOC, legal sections, #plans) carry scroll-margins
          sized for the 80px header; push every in-page jump down by the
          ticker's height while it shows. In the HTML, so it holds before
          hydration too. ArticleToc reads it to move its "being read" line. */}
      <style>{`html{scroll-padding-top:${SITE_TICKER_HEIGHT}px}`}</style>
      <Toran small className="h-[6px]" />
      <div className="flex min-h-0 flex-1 items-center">
        <Marquee duration={40} className="min-w-0 flex-1">
          {row.map((t, i) => (
            <div key={i} className="flex items-center gap-3 whitespace-nowrap pr-3 text-[13px] font-semibold text-[#f6e7c1] sm:text-sm">
              <span className={t.cls}>{t.text}</span>
              <Diya size={18} delay={i * 0.17} />
            </div>
          ))}
        </Marquee>
        <span className="sr-only">
          {phase === "live" ? "Clipiro is live." : `Clipiro launches ${DIWALI.launchLabelLong}.`}
          {monthly ? ` ${OFFER_COPY.monthly}.` : ""}
          {yearly ? ` ${OFFER_COPY.yearly}.` : ""}
          {any ? ` Applied automatically until ${DIWALI.endLabel}.` : ""}
        </span>
        {any && (
          <Link
            href={yearly ? "/pricing?billing=yearly#plans" : "/pricing#plans"}
            className="hidden h-full shrink-0 items-center gap-1.5 bg-gradient-to-r from-transparent to-[#0d0a04] to-30% pl-10 pr-2 text-sm font-bold text-[#ffd23f] no-underline hover:text-[#fff3c4] sm:flex"
          >
            Claim the offer
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </Link>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Hide announcement"
          className="flex h-[34px] w-10 shrink-0 items-center justify-center text-[#c9b98f] hover:text-[#fff3c4]"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    </div>
  );
}
