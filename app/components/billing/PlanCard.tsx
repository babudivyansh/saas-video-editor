"use client";

// One plan card, rendered identically by /pricing and by the billing
// PlansModal. Previously each surface had its own copy of this markup, so the
// modal a signed-in customer actually buys through kept the pre-audit design:
// a "Most Popular" badge that wrapped onto two lines, bullets that repeated
// the credits line directly above them, and claims already corrected on the
// marketing page.
//
// Layout (2026-09 redesign): name + tagline, price, billing line, CTA, then
// the credits line and bullets. The CTA sits above the bullets so every card's
// button lands on the same row, and the recommended card is a raised surface
// with a lime outline rather than a solid lime slab competing with the price.

import { formatMoney, type Currency } from "@/lib/currency-shared";
import { TIER_LABEL } from "@/lib/plans/tiers";
import {
  minorUnits, tierHighlights, tierSavePct, cheapestImageCost,
  monthlyCounterpart, TIER_TAGLINE,
  type DisplayPlan,
} from "@/lib/plans/display";
import { BF_COPY, BfTag, useBlackFridayLive } from "@/app/components/campaign/BlackFriday";
import { useHolidaySeason } from "@/app/components/campaign/HolidayDecor";
import { NEW_YEAR, newYearDiscountMinor } from "@/lib/campaigns/new-year";
import holiday from "@/app/components/campaign/holiday.module.css";


/** "150 min" -> "2.5 hrs"; under an hour stays in minutes. */
function minutesAsHours(min: number): string {
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} ${h === 1 ? "hr" : "hrs"}`;
}

export function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** "₹1,499" → ["₹", "1,499"], so the symbol can be set smaller than the digits. */
function splitMoney(minor: number, currency: Currency) {
  const s = formatMoney(minor, currency);
  const m = s.match(/^([^\d]+)(.*)$/);
  return m ? { symbol: m[1], digits: m[2] } : { symbol: "", digits: s };
}

interface PlanCardProps {
  plan: DisplayPlan;
  /** All subscription plans, needed to derive this tier's own yearly saving. */
  subs: DisplayPlan[];
  currency: Currency;
  highlighted: boolean;
  /** Marks the plan the viewer is already subscribed to. */
  isCurrent?: boolean;
  onSelect: (plan: DisplayPlan) => void;
  /** "compact" trims padding for the modal, where vertical space is tighter. */
  size?: "default" | "compact";
  ctaLabel?: string;
  /** The viewer's live plan: the button reads as a label, not an action. */
  ctaDisabled?: boolean;
  /** Extra classes for the card root (e.g. grid order on /pricing). */
  className?: string;
  /** One short line under the CTA (the trial terms on Pro, "Cancel anytime"). */
  footer?: React.ReactNode;
  /** "upgrade": the in-app upgrade page — white outline and white button on
   *  the recommended plan, green price, badge inside the card. Copy is shared. */
  look?: "default" | "upgrade";
  /** Black Friday 2026: the viewer would get the first-month minutes bonus
   *  (a new subscription, not an upgrade). Shows only while the sale is live. */
  bfEligible?: boolean;
}

export function PlanCard({
  plan, subs, currency, highlighted, isCurrent, onSelect, size = "default", ctaLabel, ctaDisabled = false, footer, className = "", look = "default", bfEligible = false,
}: PlanCardProps) {
  const bfLive = useBlackFridayLive();
  const bf = bfEligible && bfLive && !isCurrent && (plan.monthlyMinutes ?? 0) > 0;
  const upgrade = look === "upgrade";
  const total = minorUnits(plan, currency);
  const months = plan.intervalMonths ?? 1;
  const perMonth = Math.round(total / months);
  const baseTier = plan.tier ? TIER_LABEL[plan.tier] : plan.name.replace(/\s*\(.*\)$/, "");
  const savePct = tierSavePct(plan, subs, currency);
  const monthly = monthlyCounterpart(plan, subs);
  const wasPerMonth = monthly ? minorUnits(monthly, currency) : null;
  const compact = size === "compact";
  const price = splitMoney(perMonth, currency);
  // Christmas / New Year sale dressing (approved playground, 22 Dec 2026):
  // a red ribbon and bow on the recommended plan while its month-1 bonus
  // applies; a "40% OFF" stamp on yearly INR plans while the New Year offer
  // is live, with what the first year actually costs.
  const season = useHolidaySeason();
  const xmasBow = season === "xmas" && bf && highlighted;
  const nyDeal = season === "ny" && !isCurrent && months === 12 && currency === "INR" && (plan.monthlyMinutes ?? 0) > 0;

  return (
    <div
      className={`relative row-span-4 grid grid-rows-subgrid gap-y-5 rounded-[var(--radius-card)] border ${compact ? "p-6" : "p-7"} ${className} ${
        upgrade
          ? highlighted ? "border-2 border-fg bg-surface-1" : "border-line-strong bg-surface-1"
          : highlighted
          ? "border-primary bg-gradient-to-b from-[color-mix(in_oklab,var(--primary)_9%,var(--surface-2))] to-surface-2 to-60% shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_8%,transparent),0_24px_64px_-24px_color-mix(in_oklab,var(--primary)_35%,transparent)]"
          : "border-line bg-surface-2"
      }`}
    >
      {xmasBow && (
        <>
          <span aria-hidden="true" className={holiday.ribbon} />
          <svg aria-hidden="true" className={holiday.bow} width="96" height="70" viewBox="0 0 110 80">
            <path d="M55 37 C 25 0, 0 10, 12 37 C 22 58, 45 48, 55 37 Z M55 37 C 85 0, 110 10, 98 37 C 88 58, 65 48, 55 37 Z" fill="#ff3b30" stroke="#a8221f" strokeWidth="2" />
            <path d="M50 40 L38 74 M60 40 L72 74" stroke="#e0261b" strokeWidth="9" strokeLinecap="round" />
            <circle cx="55" cy="37" r="11" fill="#c0392b" />
          </svg>
        </>
      )}
      {nyDeal && (
        <span aria-hidden="true" className={holiday.stamp}>
          <span className="text-[24px]">{NEW_YEAR.totalPct}%</span>
          <span className="text-[11px] tracking-[0.12em]">OFF</span>
        </span>
      )}
      {highlighted && upgrade && (
        <span className="absolute right-5 top-5 whitespace-nowrap rounded-md bg-fg px-2 py-0.5 text-xs font-semibold text-bg">
          Most popular
        </span>
      )}
      {highlighted && !upgrade && (
        // whitespace-nowrap is load-bearing: at card widths this narrow the
        // pill wrapped onto two lines and hung off the top of the card.
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-primary px-3 py-1 font-mono text-[11px] font-medium uppercase leading-[14px] tracking-[0.08em] text-on-primary">
          Most popular
        </span>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <p className={upgrade ? "text-2xl font-bold text-fg" : "text-[15px] font-semibold text-fg"}>{baseTier}</p>
          {isCurrent && (
            <span className="rounded-full bg-tint-emerald px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success">
              Current
            </span>
          )}
          {bf && <BfTag>{BF_COPY.planTag}</BfTag>}
        </div>
        {plan.tier && <p className="text-[13px] text-fg-muted">{TIER_TAGLINE[plan.tier]}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        {/* flex-wrap: a struck price plus a long yearly figure ("$39.50") ran
            past a quarter-width card's edge at 1440px. */}
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {wasPerMonth != null && wasPerMonth > perMonth && (
            <s className="text-xl font-medium text-fg-subtle decoration-fg-muted" aria-label={`Was ${formatMoney(wasPerMonth, currency)} per month`}>
              {formatMoney(wasPerMonth, currency)}
            </s>
          )}
          <span className={`${compact || price.digits.includes(".") ? "text-4xl" : "text-5xl"} font-semibold leading-none tracking-tight ${upgrade ? "text-success" : "text-fg"}`}>
            <span className="text-[0.6em] align-top">{price.symbol}</span>
            {price.digits}
          </span>
          <span className="text-sm text-fg-muted">/mo</span>
        </div>
        <p className="text-[13px] text-fg-subtle">
          {months > 1 ? (
            <>
              {formatMoney(total, currency)} billed yearly
              {savePct && <span className="font-semibold text-success"> · save {savePct}%</span>}
              {nyDeal && (
                <span className="mt-1 block font-semibold text-success">
                  {formatMoney(total - newYearDiscountMinor(total), currency)} for your first year with the {NEW_YEAR.label} (UPI)
                </span>
              )}
            </>
          ) : (
            "Billed monthly"
          )}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onSelect(plan)}
          disabled={ctaDisabled}
          className={`min-h-12 w-full disabled:cursor-default disabled:!bg-transparent disabled:!text-fg-muted disabled:ring-1 disabled:ring-inset disabled:ring-line ${upgrade ? "rounded-lg" : "rounded-full"} text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
            upgrade
              ? highlighted ? "bg-fg text-bg hover:bg-fg/90" : "bg-surface-3 text-fg hover:bg-panel-raised"
              : highlighted
              ? "bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-press"
              : "bg-surface-3 text-fg ring-1 ring-inset ring-line-strong hover:bg-panel-raised hover:ring-fg-subtle"
          }`}
        >
          {ctaLabel ?? (isCurrent ? `Renew ${baseTier}` : `Get ${baseTier}`)}
        </button>
        {footer}
      </div>

      <div className={`flex flex-1 flex-col gap-3 border-t pt-5 ${
        highlighted ? "border-[color-mix(in_oklab,var(--primary)_18%,transparent)]" : "border-line"
      }`}>
        {/* Clip Minutes lead (2026-09-26 model): Auto Clips is what most people
            buy a plan for, and it now spends minutes, not credits. */}
        {plan.monthlyMinutes != null && plan.monthlyMinutes > 0 && (
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-semibold text-fg">{plan.monthlyMinutes.toLocaleString("en-IN")} Clip Minutes every month</p>
            {bf && <p className="text-xs font-semibold text-success">{BF_COPY.monthOne(plan.monthlyMinutes)}</p>}
            <p className="text-xs text-fg-subtle">
              ≈ {minutesAsHours(plan.monthlyMinutes)} of video for Auto Clips · any number of clips
            </p>
          </div>
        )}
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-semibold text-fg">
            {plan.monthlyMinutes ? "+ " : ""}{plan.monthlyCredits} {plan.monthlyMinutes ? "AI credits" : "credits"} every month
          </p>
          {/* Credits→output estimate sits under the figure it qualifies. */}
          {plan.monthlyCredits != null && plan.tier && (
            <p className="text-xs text-fg-subtle" title="On the cheapest model">
              ≈ {Math.floor(plan.monthlyCredits / cheapestImageCost)} AI images
            </p>
          )}
        </div>

        {plan.tier && (() => {
          const { inherits, bullets } = tierHighlights(plan.tier);
          return (
            <>
              {inherits && <p className="text-xs font-semibold text-fg-muted">Everything in {inherits}, plus:</p>}
              <ul className="space-y-3">
                {bullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5 text-sm text-fg-muted">
                    <CheckIcon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${upgrade ? "text-fg-muted" : "text-primary"}`} />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </>
          );
        })()}
      </div>
    </div>
  );
}
