"use client";

import { useState, useEffect } from "react";
import SiteNavbar from "@/app/components/SiteNavbar";
import SiteFooter from "@/app/components/SiteFooter";
import { SkipLink } from "@/app/components/ui/SkipLink";
import { Button } from "@/app/components/ui/Button";
import FaqAccordion from "@/app/components/ui/FaqAccordion";
import { ToastProvider, useToast } from "@/app/components/ui/Toast";
import { useAuth } from "@/app/components/AuthContext";
import { useRazorpayCheckout } from "@/app/components/useRazorpayCheckout";
import { trackFunnel } from "@/app/components/billing/trackFunnel";
import {
  PURCHASABLE_TIER_ORDER, TIER_LABEL, TRIAL_CREDITS, TRIAL_DAYS, TRIAL_MINUTES, isTrialPlan, renewalNeedsApproval,
  AUTOCLIP_RERUN_FREE_WINDOW_DAYS, FREE_TIER_MONTHLY_BONUS_CREDITS, FREE_TIER_MONTHLY_BONUS_MINUTES, FREE_TIER_SIGNUP_MINUTES, SUBSCRIPTION_ROLLOVER_CAP_MULTIPLIER,
} from "@/lib/plans/tiers";
import { IMAGE_MODELS } from "@/lib/models/imageModels";
import { AUDIO_RATE_LABEL } from "@/lib/audio-pricing";
import { formatMoney, browserCurrency, type Currency } from "@/lib/currency-shared";
import { PlanCard } from "@/app/components/billing/PlanCard";
// Price maths and tier copy are shared with the billing PlansModal so the two
// surfaces can't drift — the modal a signed-in customer buys through had been
// left on the pre-audit design while this page was rebuilt.
import { minorUnits, yearlySavePct, cheapestImageCost } from "@/lib/plans/display";
import { PricingHero, TrustRow } from "./_components/PricingHero";
import { FreeCard } from "./_components/FreeCard";
import { CreditsExplainer } from "./_components/CreditsExplainer";
import { AddonStrip } from "./_components/AddonStrip";
import { CompareTable } from "./_components/CompareTable";
import { CheckoutModal } from "./_components/CheckoutModal";
import { useCreatorDiscount } from "@/app/components/billing/useCreatorDiscount";
import PricingOfferRibbon from "@/app/components/campaign/PricingOfferRibbon";
import { HolidayPricingBanner, useHolidaySeason } from "@/app/components/campaign/HolidayDecor";
import { chosenOfferHref } from "@/app/components/billing/BillingOverlayContext";
import { BF_COPY, bfPlanEligibleFor, useBlackFridayLive } from "@/app/components/campaign/BlackFriday";
import { bfPackBonus, bfPlanBonus } from "@/lib/campaigns/black-friday";
import type { DbPlan, ToolCost } from "./_components/types";
import { GST_RATE_PERCENT } from "@/lib/invoice/seller";

// Both ends of the image-price range, derived rather than asserted — the FAQ
// used to claim "1-8 credits" when the cheapest model is 2.
const MAX_IMAGE_COST = Math.max(...IMAGE_MODELS.map(m => m.creditCost));

const FAQS = [
  {
    question: "What is a credit?",
    answer: `Credits pay for AI tools, and each tool has a set price: ${cheapestImageCost}-${MAX_IMAGE_COST} credits for an image, ${AUDIO_RATE_LABEL.voiceover} for a voiceover. Subscription credits refill monthly and unused ones roll over, up to ${SUBSCRIPTION_ROLLOVER_CAP_MULTIPLIER}× your allowance. Add-on pack credits never expire, even if your subscription lapses.`,
  },
  {
    question: "Can I cancel anytime?",
    answer: "Yes. Cancel from your account settings and keep your plan until the end of the current billing period. No cancellation fees.",
  },
  {
    question: "Do you offer refunds?",
    answer: "Yes. For a new subscription, a renewal or a pack, ask within 3 days of the payment, before using any of the minutes or credits it gave you, and we refund you in full. A refunded subscription ends straight away. See the Refund Policy for details.",
  },
  {
    question: "Can I switch plans later?",
    answer: "Yes, from your billing page at any time. Switching starts a fresh term on the new plan from that day. Credits and minutes already in your account come with you, and any paid months left on a yearly plan are added to your account as Clip Minutes that never expire.",
  },
  {
    question: "Can I use the clips commercially?",
    answer: "Yes. Everything you make with Clipiro is yours to use commercially on any platform: YouTube, Instagram, client work and more.",
  },
  {
    question: "What payment methods do you accept?",
    answer: "UPI, credit and debit cards, net banking and all major wallets (Paytm, PhonePe, Google Pay), via Razorpay.",
  },
  {
    question: "Is there a free plan?",
    answer: `Yes. New accounts start with ${FREE_TIER_SIGNUP_MINUTES} watermarked Clip Minutes for Auto Clip, then get ${FREE_TIER_MONTHLY_BONUS_MINUTES} minutes and ${FREE_TIER_MONTHLY_BONUS_CREDITS} AI credits every month. The free tools (audio balancer, MP3 converter, video compressor, YouTube and Instagram downloaders) never use credits. No card required.`,
  },
];

// ToastProvider is not mounted globally in this app (see app/dashboard/page.tsx),
// so the page wraps itself to show the post-payment confirmation.
export default function PricingClient({ initialPlans }: { initialPlans: DbPlan[] }) {
  return (
    <ToastProvider>
      <PricingPageInner initialPlans={initialPlans} />
    </ToastProvider>
  );
}

function PricingPageInner({ initialPlans }: { initialPlans: DbPlan[] }) {
  const { user, openAuthModal, isLoading: authLoading } = useAuth();
  // A signed-in visit to /pricing is a plans view in the paywall funnel.
  const signedInId = user?.id ?? null;
  useEffect(() => {
    if (signedInId) trackFunnel({ type: "plans_viewed", placement: "pricing_page" });
  }, [signedInId]);
  const { startCheckout, activeId } = useRazorpayCheckout();
  const { showToast } = useToast();
  // Server-rendered plans (page.tsx); fetched here only when the server had
  // none (e.g. the DB-less build prerender).
  const [plans, setPlans] = useState<DbPlan[]>(initialPlans);
  const [plansLoading, setPlansLoading] = useState(initialPlans.length === 0);
  // A failed fetch used to read as "Pricing is being updated" with no way to
  // try again.
  const [plansFailed, setPlansFailed] = useState(false);
  const [plansAttempt, setPlansAttempt] = useState(0);
  // Mobile sticky CTA: only once the plan cards are scrolled out of view
  // ABOVE the viewport (not before the visitor has reached them).
  const [showSticky, setShowSticky] = useState(false);
  useEffect(() => {
    const el = document.getElementById("plans");
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      setShowSticky(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const [term, setTerm] = useState(1);
  // ?billing=yearly (the Diwali banners' "Claim" links) opens on yearly prices.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("billing") === "yearly") setTerm(12);
  }, []);
  // Default from the browser locale, then let the visitor override. Set in an
  // effect rather than during render so server and client markup agree.
  const [currency, setCurrency] = useState<Currency>("INR");
  useEffect(() => {
    setCurrency(browserCurrency());
  }, []);
  const [toolCosts, setToolCosts] = useState<ToolCost[]>([]);

  // Checkout state. A subscription checkout is exactly its plan — no add-on
  // bundling, no coupon: both were shown here but never charged or applied
  // (see app/pricing/_components/CheckoutModal.tsx).
  const [checkoutPlan, setCheckoutPlan] = useState<DbPlan | null>(null);
  const creatorDiscount = useCreatorDiscount(!!user);
  const [checkoutTrial, setCheckoutTrial] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");

  // Derived loading flags from the shared checkout hook.
  const checkoutLoading = checkoutPlan != null && activeId === checkoutPlan.slug;
  const buyingPack = activeId;

  useEffect(() => {
    if (initialPlans.length > 0 && plansAttempt === 0) return;
    setPlansLoading(true);
    setPlansFailed(false);
    fetch("/api/plans")
      .then(res => { if (!res.ok) throw new Error(String(res.status)); return res.json(); })
      .then((data: { plans: DbPlan[] }) => setPlans(data.plans ?? []))
      .catch(() => { setPlans([]); setPlansFailed(true); })
      .finally(() => setPlansLoading(false));
  }, [initialPlans.length, plansAttempt]);

  // Live per-feature credit costs for the "Cost per tool" tab.
  useEffect(() => {
    fetch("/api/tool-costs")
      .then(res => (res.ok ? res.json() : { tools: [] }))
      .then((data: { tools: ToolCost[] }) => setToolCosts(data.tools ?? []))
      .catch(() => setToolCosts([]));
  }, []);

  // Detect ?success=1 after Razorpay redirect
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("success") === "1") {
      // Black Friday 2026: the total INCLUDING the bonus, set by the buy
      // handlers below while the sale is live.
      const total = Number(params.get("minutes") ?? 0);
      const bonus = Number(params.get("bfBonus") ?? 0);
      showToast(
        bonus > 0
          ? params.get("kind") === "plan"
            ? `Payment successful! Your first month has ${total.toLocaleString("en-IN")} Clip Minutes, including +${bonus.toLocaleString("en-IN")} ${BF_COPY.label} bonus.`
            : `Payment successful! ${total.toLocaleString("en-IN")} Clip Minutes are on their way, including +${bonus.toLocaleString("en-IN")} ${BF_COPY.label} bonus.`
          : "Payment successful! Credits will appear in your account shortly.",
      );
      window.history.replaceState({}, "", "/pricing");
    }
  }, [showToast]);

  const packs = plans.filter(p => p.kind === "pack");
  const minutePacks = plans.filter(p => p.kind === "minute_pack");
  const subs  = plans.filter(p => p.kind === "subscription");
  const savePct = yearlySavePct(subs, currency);

  // True only while the subscription period hasn't lapsed.
  const hasActivePlan =
    !!user?.subscriptionEndsAt && new Date(user.subscriptionEndsAt) > new Date();

  // The trial is a first-purchase offer on the monthly Pro plan — the
  // same rule /api/billing/checkout enforces (lib/billing/trial.ts). Signed-out
  // visitors see it too — a new account is always eligible — and are sent to
  // register first.
  const trialEligible = !user || (!user.trialUsedAt && !user.hasPurchased && !hasActivePlan);
  // Black Friday 2026: a new subscription gets month 1's minutes doubled; an
  // upgrade from a running paid plan doesn't (mirrors api/billing/checkout).
  const bfLive = useBlackFridayLive();
  const bfPlanEligible = bfPlanEligibleFor(user);

  const openCheckout = (plan: DbPlan, trial = false) => {
    setCheckoutPlan(plan);
    setCheckoutTrial(trial);
    setCheckoutError("");
  };

  const selectPlan = (plan: DbPlan, trial = false) => {
    if (authLoading) return;
    if (user) openCheckout(plan, trial);
    else openAuthModal("register", plan.tier ? TIER_LABEL[plan.tier] : plan.name, false,
      chosenOfferHref({ intent: trial ? "trial" : "plan", slug: plan.slug, currency }));
  };

  const handlePay = () => {
    if (!checkoutPlan) return;
    setCheckoutError("");
    startCheckout({
      placement: "pricing_page",
      planId: checkoutPlan.slug,
      trial: checkoutTrial,
      currency,
      // A trial start charges ₹0, so "Payment successful!" was the wrong
      // message — land on Billing, which says the trial has started, when it
      // ends, what it costs after, and how to cancel.
      onSuccess: () => {
        const bonus = bfLive && bfPlanEligible ? bfPlanBonus(checkoutPlan.monthlyMinutes ?? 0) : 0;
        window.location.href = checkoutTrial
          ? "/dashboard?billing=1&success=trial"
          : bonus > 0
            ? `/pricing?success=1&kind=plan&minutes=${(checkoutPlan.monthlyMinutes ?? 0) + bonus}&bfBonus=${bonus}`
            : "/pricing?success=1";
      },
      onError: setCheckoutError,
    });
  };

  const handleBuyPack = (pack: DbPlan) => {
    if (authLoading) return;
    // Packs are open to everyone now (no bundle-with-a-plan toggle), including
    // signed-out visitors — send them to register rather than erroring.
    if (!user) {
      openAuthModal("register", pack.name, false, chosenOfferHref({ intent: "pack", slug: pack.slug, currency }));
      return;
    }
    setCheckoutError("");
    startCheckout({
      placement: "pricing_page",
      planId: pack.slug,
      currency,
      onSuccess: () => {
        const bonus = bfLive && pack.kind === "minute_pack" ? bfPackBonus(pack.minutes ?? 0) : 0;
        window.location.href = bonus > 0
          ? `/pricing?success=1&kind=pack&minutes=${(pack.minutes ?? 0) + bonus}&bfBonus=${bonus}`
          : "/pricing?success=1";
      },
      onError: (msg) => showToast(msg, "error"),
    });
  };

  const stickyPlan = subs.find((p) => p.tier === "pro" && p.intervalMonths === term) ?? null;
  const stickyTrial = !!stickyPlan && isTrialPlan(stickyPlan) && trialEligible;
  const stickyPerMonth = stickyPlan
    ? formatMoney(Math.round(minorUnits(stickyPlan, currency) / (stickyPlan.intervalMonths ?? 1)), currency)
    : "";

  // Christmas sells the Clip Minutes packs (2× on every one), so they sit right
  // under its banner; the rest of the year the plans come first.
  const packsFirst = useHolidaySeason() === "xmas";
  const minuteStrip = !plansLoading && (
    <div id="packs" className={`scroll-mt-24 ${packsFirst ? "mt-6" : ""}`}>
      <AddonStrip packs={minutePacks} unit="minutes" currency={currency} buyingPack={buyingPack} onBuy={handleBuyPack} />
    </div>
  );
  // The strip appears after the page has loaded, too late for the browser to
  // follow a /pricing#packs link itself.
  useEffect(() => {
    if (packsFirst && window.location.hash === "#packs") document.getElementById("packs")?.scrollIntoView();
  }, [packsFirst]);

  const cards = PURCHASABLE_TIER_ORDER
    .map(tier => subs.find(p => p.tier === tier && p.intervalMonths === term))
    .filter((p): p is DbPlan => !!p);

  return (
    <div className="min-h-screen overflow-x-clip bg-bg text-fg">
      <SkipLink />
      <SiteNavbar solid />
      <main id="main" tabIndex={-1} className="outline-none">

      <PricingHero
        term={term}
        onTerm={setTerm}
        currency={currency}
        onCurrency={setCurrency}
        savePct={savePct}
      />

      {/* Diwali 2026 offer — nothing outside 8–15 Nov. */}
      <PricingOfferRibbon term={term} onTerm={setTerm} currency={currency} />
      {/* Christmas (23–26 Dec) and New Year (27 Dec – 5 Jan) sale banner. */}
      <HolidayPricingBanner term={term} onTerm={setTerm} currency={currency} />

      {packsFirst && minuteStrip}

      {/* ── Plans ── */}
      <section id="plans" className="mx-auto relative mt-12 w-full scroll-mt-24 max-w-[80rem] px-4 md:px-10 sm:mt-14">
        {plansLoading ? (
          <div className="grid items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="h-[520px] animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-2 p-7">
                <div className="h-3 w-16 rounded bg-surface-3" />
                <div className="mt-3 h-3 w-32 rounded bg-surface-3" />
                <div className="mt-6 h-10 w-28 rounded bg-surface-3" />
                <div className="mt-6 h-12 w-full rounded-full bg-surface-3" />
                <div className="mt-6 space-y-3">
                  <div className="h-3 w-full rounded bg-surface-3" />
                  <div className="h-3 w-5/6 rounded bg-surface-3" />
                  <div className="h-3 w-4/6 rounded bg-surface-3" />
                </div>
              </div>
            ))}
          </div>
        ) : plansFailed ? (
          <div role="alert" className="py-12 text-center">
            <p className="text-sm text-fg-muted">We couldn&apos;t load our plans just now.</p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => setPlansAttempt((n) => n + 1)}>Try again</Button>
          </div>
        ) : cards.length === 0 ? (
          <p className="py-12 text-center text-sm text-fg-muted">Pricing is being updated. Please check back shortly.</p>
        ) : (
          // items-stretch so all four cards (Starter + three paid) share the
          // tallest height; each card uses the same section order, so price,
          // CTA and bullets line up.
          <div className="grid items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FreeCard currency={currency} />
            {cards.map(plan => {
              const isPro = plan.tier === "pro";
              const offerTrial = isTrialPlan(plan) && trialEligible;
              const perMonth = formatMoney(Math.round(minorUnits(plan, currency) / (plan.intervalMonths ?? 1)), currency);
              return (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  subs={subs}
                  currency={currency}
                  highlighted={isPro}
                  // Recommended plan first on phones, where only one card is on screen.
                  className={isPro ? "max-sm:order-first" : ""}
                  onSelect={p => selectPlan(p, offerTrial)}
                  bfEligible={bfPlanEligible}
                  ctaLabel={offerTrial ? `Start ${TRIAL_DAYS}-day free trial` : undefined}
                  footer={
                    offerTrial ? (
                      <p className="text-center text-xs text-fg-muted">
                        {TRIAL_MINUTES} Clip Minutes + {TRIAL_CREDITS} credits to try · then {perMonth}/mo ·{" "}
                        <button type="button" onClick={() => selectPlan(plan)} className="font-medium text-primary underline-offset-2 hover:underline">
                          or buy now
                        </button>
                      </p>
                    ) : currency === "INR" && renewalNeedsApproval(plan) ? (
                      // RBI: an e-mandate debit over ₹15,000 needs the customer's
                      // approval, so this renewal won't go through unattended.
                      <p className="text-center text-xs text-fg-subtle">Cancel anytime · your bank asks you to approve each yearly renewal</p>
                    ) : (
                      <p className="text-center text-xs text-fg-subtle">Cancel anytime</p>
                    )
                  }
                />
              );
            })}
          </div>
        )}
        <TrustRow />
        {/* Mirrors lib/invoice: INR prices are GST-inclusive (splitInclusive)
            and get a tax invoice; USD purchases don't yet. */}
        <p className="mx-auto mt-4 max-w-2xl px-4 text-center text-xs text-fg-subtle">
          {currency === "INR"
            ? `Prices in ₹ include ${GST_RATE_PERCENT}% GST. Every payment gets a GST tax invoice — add your GSTIN in billing settings to claim input tax credit.`
            : `Paying in ₹? Those prices include ${GST_RATE_PERCENT}% GST and come with a GST tax invoice.`}
        </p>
      </section>

      {/* Mounted only once plans have loaded: Tabs picks its initial tab on
          mount, and if /api/tool-costs answered first the section opened on
          "Cost per tool" and stayed there. */}
      {!plansLoading && (
        <CreditsExplainer
          subs={subs}
          term={term}
          toolCosts={toolCosts}
          onChoose={plan => {
            document.getElementById("plans")?.scrollIntoView({ behavior: "smooth" });
            selectPlan(plan);
          }}
        />
      )}

      {!packsFirst && minuteStrip}

      {!plansLoading && (
        <AddonStrip
          packs={packs}
          currency={currency}
          buyingPack={buyingPack}
          onBuy={handleBuyPack}
        />
      )}

      {!plansLoading && subs.length > 0 && <CompareTable subs={subs} term={term} />}

      {/* ── FAQ ── */}
      <section className="mx-auto grid w-full gap-8 max-w-[80rem] px-4 md:px-10 pb-20 sm:pb-28 lg:grid-cols-12 lg:gap-6">
        <div className="flex flex-col gap-3 lg:col-span-4">
          <h2 className="text-3xl font-semibold tracking-[-0.025em] text-fg sm:text-4xl">Questions</h2>
          <p className="text-[15px] leading-relaxed text-fg-muted">
            Can&apos;t find it here?{" "}
            <a href="mailto:support@clipiro.com" className="text-primary hover:text-primary-hover">Email support</a>.
            We reply within 24 hours.
          </p>
        </div>
        <div className="lg:col-span-8">
          <FaqAccordion items={FAQS} />
        </div>
      </section>

      {/* ── How billing works ── the one passage answer engines quote for
          "how does Clipiro pricing work", in plain text rather than spread
          across the cards' bullet lists. Sits right above the closing
          "Your first clips are free" CTA, at the same width. */}
      <section aria-labelledby="how-billing-works" className="mx-auto w-full max-w-[80rem] px-4 md:px-10 pb-6">
        <div className="rounded-[var(--radius-card)] border border-line bg-surface-2 px-5 py-4 sm:px-6">
          <h2 id="how-billing-works" className="text-sm font-semibold text-fg">How Clipiro pricing works</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
            AutoClip is billed in Clip Minutes: one minute per minute of uploaded video, however many clips it makes, and
            re-running the same video within {AUTOCLIP_RERUN_FREE_WINDOW_DAYS} days is free. The other AI tools share one
            credit balance, and the free utilities cost nothing. The free plan starts with {FREE_TIER_SIGNUP_MINUTES}{" "}
            watermarked Clip Minutes, then {FREE_TIER_MONTHLY_BONUS_MINUTES} a month, with no card{savePct ? `, and yearly billing saves ${savePct}%` : ""}.
          </p>
        </div>
      </section>

      {/* ── Closing CTA ── */}
      <section className="mx-auto w-full max-w-[80rem] px-4 md:px-10 pb-24">
        <div className="relative flex flex-col gap-6 overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface-2 p-8 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-32 -top-52 h-[520px] w-[520px] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--primary)_14%,transparent),transparent)]"
          />
          <div className="relative flex flex-col gap-2">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-3xl">Your first clips are free.</h2>
            <p className="text-[15px] text-fg-muted">
              {FREE_TIER_MONTHLY_BONUS_CREDITS} credits and {FREE_TIER_MONTHLY_BONUS_MINUTES} Clip Minutes a month. No card required.
            </p>
          </div>
          <div className="relative flex flex-wrap gap-3">
            {user ? (
              <button
                type="button"
                onClick={() => document.getElementById("plans")?.scrollIntoView({ behavior: "smooth" })}
                className="min-h-12 rounded-full bg-primary px-6 text-[15px] font-semibold text-on-primary hover:bg-primary-hover"
              >
                Choose a plan
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal("register")}
                className="min-h-12 rounded-full bg-primary px-6 text-[15px] font-semibold text-on-primary hover:bg-primary-hover"
              >
                Start free
              </button>
            )}
            <a
              href="mailto:support@clipiro.com"
              className="flex min-h-12 items-center rounded-full px-6 text-[15px] font-semibold text-fg ring-1 ring-inset ring-line-strong hover:bg-surface-3"
            >
              Talk to us
            </a>
          </div>
        </div>
      </section>
      </main>

      {/* Phones: once the plan cards have scrolled out of view, keep the
          recommended plan one tap away instead of a long scroll back up. */}
      {stickyPlan && showSticky && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 px-4 py-3 backdrop-blur sm:hidden" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-fg">{TIER_LABEL[stickyPlan.tier as keyof typeof TIER_LABEL] ?? stickyPlan.name}</p>
              <p className="text-xs text-fg-muted">{stickyPerMonth}/mo{stickyTrial ? ` · ${TRIAL_DAYS}-day free trial` : ""}</p>
            </div>
            <Button onClick={() => selectPlan(stickyPlan, stickyTrial)}>{stickyTrial ? "Start free trial" : "Get started"}</Button>
          </div>
        </div>
      )}

      {checkoutPlan && (
        <CheckoutModal
          plan={checkoutPlan}
          trial={checkoutTrial}
          currency={currency}
          activePlanEndsAt={hasActivePlan && user?.subscriptionEndsAt ? user.subscriptionEndsAt : null}
          loading={checkoutLoading}
          error={checkoutError}
          onPay={handlePay}
          onClose={() => setCheckoutPlan(null)}
          creatorDiscount={creatorDiscount}
          bfEligible={bfPlanEligible}
        />
      )}

      <SiteFooter />
    </div>
  );
}
