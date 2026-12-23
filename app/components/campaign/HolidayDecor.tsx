"use client";
/* eslint-disable @next/next/no-img-element -- decorative clip thumbnails at fixed sizes */

// Christmas Sale + New Year Sale theme across the site, in the two designs
// approved on 22 Dec 2026: "Tree of clips" (X3) for Christmas and "Party
// balloons" (N3, lime) for New Year.
//
//   HolidayHeroBanner     homepage, above the hero
//   HolidayGarland        under the nav on every marketing page (SiteNavbar)
//   HolidayPricingBanner  /pricing, above the plan cards
//   HolidayDashboardCard  dashboard Home
//   HolidayFooterBand     top of the footer on every marketing page
//
// Which season shows comes from the sales themselves: Christmas while the 2×
// minutes sale named XMAS26 is live (lib/campaigns/black-friday.ts), New Year
// while the yearly offer is live and configured (lib/campaigns/new-year.ts).
// Outside both, everything renders nothing. ?bfPreview=live / ?nyPreview=live
// preview them (dev, or admins on prod).

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useOptionalAuthUser } from "@/app/components/AuthContext";
import { useBillingOverlay } from "@/app/components/billing/BillingOverlayContext";
import { CHRISTMAS, currentMinutesSale } from "@/lib/campaigns/black-friday";
import { NEW_YEAR } from "@/lib/campaigns/new-year";
import { useBlackFridayLive } from "./BlackFriday";
import { useNewYearLive } from "./NewYear";
import { SettledSnow } from "./SettledSnow";
import s from "./holiday.module.css";

/** Pages whose one job is getting someone into their account: no sale effect may
 *  sit over the form. */
export const SIGN_IN_PAGES = /^\/(login|register|reset-password|reset-password-request|verify-email|change-email-confirm|delete-account)(\/|$)/;

export type HolidaySeason = "xmas" | "ny";

export function useHolidaySeason(): HolidaySeason | null {
  const minutesSaleLive = useBlackFridayLive();
  const nyLive = useNewYearLive();
  // The two windows never overlap, so New Year being "live" during Christmas
  // can only be ?nyPreview=live: the preview wins.
  if (nyLive) return "ny";
  if (minutesSaleLive && currentMinutesSale().code === CHRISTMAS.code) return "xmas";
  return null;
}

/** The sale's final day (its last 24 hours, which end 11:59 PM IST): the
 *  theme turns urgent — red pulsing pill, "ends tonight", seconds ticking.
 *  ?lastDay=1 previews it (dev, or admins on prod), ?lastDay=0 clears that. */
export function useHolidayLastDay(season: HolidaySeason | null): boolean {
  const [now, setNow] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const user = useOptionalAuthUser();
  useEffect(() => {
    const KEY = "clipiro:holiday:last-day-preview";
    const flag = new URLSearchParams(window.location.search).get("lastDay");
    try {
      if (flag === "1") window.sessionStorage.setItem(KEY, "1");
      if (flag === "0") window.sessionStorage.removeItem(KEY);
      setPreview(window.sessionStorage.getItem(KEY) === "1");
    } catch {
      setPreview(flag === "1");
    }
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 60_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, []);
  if (!season || now === null) return false;
  const previewAllowed = process.env.NODE_ENV !== "production" || user?.role === "ADMIN";
  if (preview && previewAllowed) return true;
  const end = COPY[season].endsAt;
  return now > end - 86_400_000 && now <= end;
}

/** When the countdown in last-day mode counts to: the real end, or in a
 *  preview a believable "tonight" a few hours away. */
function lastDayTarget(season: HolidaySeason, now: number): number {
  const end = COPY[season].endsAt;
  return now > end - 86_400_000 && now <= end ? end : now + (6 * 60 + 42) * 60_000;
}

const COPY = {
  xmas: {
    label: "Christmas Sale",
    ends: `Ends ${CHRISTMAS.endLabel}, 11:59 PM IST`,
    endsAt: CHRISTMAS.endsAt,
    cta: "Get 2× minutes",
    href: "/pricing#packs",
  },
  ny: {
    label: "New Year Sale",
    ends: `Ends ${NEW_YEAR.endLabel}, 11:59 PM IST`,
    endsAt: NEW_YEAR.endsAt,
    cta: "Grab the deal",
    href: "/pricing?billing=yearly#plans",
  },
} as const;

/** Deterministic pseudo-random list, so server and client draw the same decor. */
function seeded(n: number, seed: number): number[] {
  const out: number[] = [];
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 16807) % 2147483647;
    out.push(x / 2147483647);
  }
  return out;
}

/** Days/hours/minutes left. Null until mounted so server and client agree. */
function useCountdown(season: HolidaySeason, lastDay: boolean): { k: string; v: string }[] | null {
  const [now, setNow] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, lastDay ? 1_000 : 30_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [lastDay]);
  useEffect(() => {
    const t = setTimeout(() => setTarget(lastDay ? lastDayTarget(season, Date.now()) : COPY[season].endsAt), 0);
    return () => clearTimeout(t);
  }, [season, lastDay]);
  if (now === null || target === null) return null;
  const left = Math.max(0, target - now);
  const hrs = { k: "hrs", v: String(Math.floor((left % 86_400_000) / 3_600_000)).padStart(2, "0") };
  const min = { k: "min", v: String(Math.floor((left % 3_600_000) / 60_000)).padStart(2, "0") };
  if (lastDay) return [hrs, min, { k: "sec", v: String(Math.floor((left % 60_000) / 1_000)).padStart(2, "0") }];
  return [{ k: "days", v: String(Math.floor(left / 86_400_000)) }, hrs, min];
}

export function Countdown({ season, small = false }: { season: HolidaySeason; small?: boolean }) {
  const lastDay = useHolidayLastDay(season);
  const units = useCountdown(season, lastDay) ?? [{ k: "days", v: "–" }, { k: "hrs", v: "––" }, { k: "min", v: "––" }];
  const box = lastDay ? "bg-[#ff3b30]/15 text-[#ff3b30]" : season === "xmas" ? "bg-white/10 text-white" : "bg-[#071006]/10 text-[#071006]";
  const num = lastDay ? "text-[#ff3b30]" : season === "xmas" ? "text-[#c8ff55]" : "text-[#071006]";
  return (
    <div className="flex gap-2" aria-label="Time left in the sale">
      {units.map((u) => (
        <div key={u.k} className={`flex flex-col items-center rounded-xl ${box} ${small ? "min-w-[48px] px-1.5 py-1.5" : "min-w-[62px] px-2 py-2"}`}>
          <span className={`font-black tabular-nums leading-none ${num} ${small ? "text-lg" : "text-[26px]"}`}>{u.v}</span>
          <span className="mt-1 text-[10px] uppercase tracking-[0.1em] opacity-75">{u.k}</span>
        </div>
      ))}
    </div>
  );
}

// ── Decor pieces ────────────────────────────────────────────────────────────

export function Snowfall({ count = 50, fall = 520, className = "" }: { count?: number; fall?: number; className?: string }) {
  const r = seeded(count * 3, 7);
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {Array.from({ length: count }, (_, i) => {
        const size = 2 + r[i * 3] * 5;
        return (
          <span
            key={i}
            className={s.snow}
            style={{
              left: `${r[i * 3 + 1] * 100}%`, width: size, height: size, opacity: 0.3 + r[i * 3 + 2] * 0.6,
              animationDuration: `${7 + r[i * 3] * 9}s`, animationDelay: `${-r[i * 3 + 2] * 12}s`,
              ["--fall" as string]: `${fall}px`,
            } as CSSProperties}
          />
        );
      })}
    </div>
  );
}

const CONFETTI = ["bg-[#071006]", "bg-[#ff4dc4]", "bg-[#4ea8ff]", "bg-[#ff7a45]", "bg-white/90"];

export function Confetti({ count = 46, fall = 520, className = "" }: { count?: number; fall?: number; className?: string }) {
  const r = seeded(count * 3, 11);
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`${s.confetti} ${CONFETTI[i % CONFETTI.length]}`}
          style={{
            left: `${r[i * 3] * 100}%`, width: 6 + r[i * 3 + 1] * 6, height: 11 + r[i * 3 + 2] * 11,
            animationDuration: `${6 + r[i * 3 + 1] * 7}s`, animationDelay: `${-r[i * 3 + 2] * 10}s`,
            ["--fall" as string]: `${fall}px`,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}

const TREE_CLIPS = [
  ["cr1-2", 97], ["cr4-4", 99], ["cr5-2", 98], ["cr2-3", 96], ["cr3-2", 95],
  ["cr1-4", 99], ["cr2-5", 97], ["cr4-2", 98], ["cr1-5", 96], ["cr2-2", 95],
] as const;
const LIGHTS = ["text-[#ff4d4d]", "text-[#ffd23f]", "text-[#c8ff55]", "text-[#4ea8ff]"];

// Browsers shorten long decimals in the server's style="" text, and React then
// sees a mismatch and rebuilds the page. Two decimals survive the round trip.
const px = (n: number) => Math.round(n * 100) / 100;

/** A Christmas tree made of AutoClip clip cards, with lights and a star.
 *  Drawn in a box of width 360·scale × height 470·scale. */
export function ClipTree({ scale = 1, className = "" }: { scale?: number; className?: string }) {
  const W = px(360 * scale);
  const step = 82 * scale;
  const h = px(108 * scale);
  const w = Math.round((h * 9) / 16);
  let k = 0;
  const cards: { x: number; y: number; rot: number; src: string; score: number }[] = [];
  [1, 2, 3, 4].forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const [src, score] = TREE_CLIPS[k % TREE_CLIPS.length];
      cards.push({ x: px(W / 2 - (n * step) / 2 + i * step + (step - w) / 2), y: px((70 + row * 80) * scale), rot: (i - (n - 1) / 2) * 4, src, score });
      k++;
    }
  });
  const lights = Array.from({ length: 24 }, (_, i) => ({
    x: px(W / 2 + Math.sin(i * 1.3) * (14 + i * 6.2) * scale),
    y: px((88 + i * 13.5) * scale),
    c: LIGHTS[i % LIGHTS.length],
    d: px((i % 5) * 0.3),
  }));
  return (
    <div aria-hidden="true" className={`pointer-events-none ${/\babsolute\b/.test(className) ? "" : "relative"} ${className}`} style={{ width: W, height: px(470 * scale) }}>
      {cards.map((c, i) => (
        <div key={i} className={s.clip} style={{ left: c.x, top: c.y, width: w, height: h, transform: `rotate(${c.rot}deg)` }}>
          <img src={`/hero/demo/${c.src}.webp`} alt="" loading="lazy" />
          <span className={s.score} style={{ fontSize: px(13 * scale) }}>{c.score}</span>
        </div>
      ))}
      {lights.map((l, i) => (
        <span key={i} className={`${s.light} ${l.c}`} style={{ left: l.x, top: l.y, width: px(10 * scale), height: px(10 * scale), animationDelay: `${l.d}s` }} />
      ))}
      <svg className={`absolute ${s.star}`} style={{ left: px(W / 2 - 34 * scale), top: 0 }} width={px(68 * scale)} height={px(68 * scale)} viewBox="0 0 24 24">
        <path d="M12 1.5l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.6l-6.4 3.5L7 14l-5.3-5 7.2-.9z" fill="#ffd23f" stroke="#fff3c4" strokeWidth="0.6" />
      </svg>
      <div className="absolute rounded-md bg-[#6b3f1f]" style={{ left: px(W / 2 - 24 * scale), top: px(392 * scale), width: px(48 * scale), height: px(46 * scale) }} />
    </div>
  );
}

const BALLOONS = [
  { t: "2", c: s.bDark, r: -8 },
  { t: "0", c: s.bPink, r: 4 },
  { t: "2", c: s.bBlue, r: -4 },
  { t: "7", c: s.bOrange, r: 8 },
];

/** Four balloons spelling 2027. Box: (4·size·1.0) wide × size·2.2 tall. */
export function Balloons2027({ size = 140, className = "" }: { size?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`pointer-events-none ${/\babsolute\b/.test(className) ? "" : "relative"} ${className}`} style={{ width: size * 4, height: size * 2.2 }}>
      {BALLOONS.map((b, i) => (
        <div
          key={i}
          className={s.balloon}
          style={{ left: i * size * 0.97, top: (i % 2 ? 0 : 0.28) * size, animationDelay: `${i * 0.5}s`, ["--r" as string]: `${b.r}deg` } as CSSProperties}
        >
          <div className={`${s.balloonBody} ${b.c}`} style={{ width: size, height: size * 1.2, fontSize: size * 0.78 }}>{b.t}</div>
          <svg width={size} height={size * 0.9} viewBox="0 0 100 90" preserveAspectRatio="none">
            <path d="M50 0 C 40 30, 62 55, 46 90" stroke="#071006" strokeWidth="1.6" fill="none" />
          </svg>
        </div>
      ))}
    </div>
  );
}

function Pill({ season, children }: { season: HolidaySeason; children: React.ReactNode }) {
  const lastDay = useHolidayLastDay(season);
  return (
    <span className={`inline-flex w-fit items-center gap-2 rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-[0.14em] md:text-sm ${
      lastDay ? `bg-[#e0261b] text-white ${s.urgent}` : season === "xmas" ? "bg-[#c8ff55] text-[#071006]" : "bg-[#071006] text-[#c8ff55]"
    }`}>
      {lastDay ? `Last day · ${season === "xmas" ? "Christmas" : "New Year"} Sale ends tonight` : children}
    </span>
  );
}

/** "Ends 26 Dec, 11:59 PM IST", or on the last day "Ends tonight, 11:59 PM IST". */
export function EndsLabel({ season }: { season: HolidaySeason }) {
  return <>{useHolidayLastDay(season) ? "Ends tonight, 11:59 PM IST" : COPY[season].ends}</>;
}

export function holidayCopy(season: HolidaySeason) {
  return COPY[season];
}

// ── Homepage banner ─────────────────────────────────────────────────────────

export function HolidayHeroBanner() {
  const season = useHolidaySeason();
  if (!season) return null;
  const xmas = season === "xmas";
  const c = COPY[season];
  return (
    <section aria-label={c.label} className={`relative overflow-hidden font-sans ${xmas ? `${s.xmasNight} text-white` : s.lime}`}>
      {xmas ? <Snowfall /> : <Confetti />}
      {xmas && <div aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-16 md:h-20 ${s.snowGround}`} />}
      <div aria-hidden="true" className={`pointer-events-none absolute bottom-6 right-[4%] hidden lg:right-[8%] ${xmas ? "md:block" : "xl:block"}`}>
        {xmas ? <ClipTree scale={1.08} /> : <Balloons2027 size={124} className="mb-10" />}
      </div>
      <div className="relative mx-auto flex w-full max-w-[80rem] flex-col gap-5 px-4 pb-24 pt-12 md:px-10 md:pb-28 md:pt-16">
        <Pill season={season}>{xmas ? "🎄 Christmas Sale" : "🎉 New Year Sale"}</Pill>
        <h2 className="m-0 max-w-[640px] text-[44px] font-black leading-[0.98] tracking-[-0.04em] md:text-[80px]">
          {xmas ? <>Your best clips, <span className="text-[#ffd23f]">lit up.</span></> : <>Party price:<br />{NEW_YEAR.totalPct}% off</>}
        </h2>
        <p className={`m-0 max-w-[560px] text-base md:text-xl ${xmas ? "text-[#cfe3ec]" : "font-medium text-[#1d2a10]"}`}>
          {xmas ? (
            <>AutoClip turns one long video into a tree full of shorts. This week every Clip Minutes pack comes with <b className="text-white">double the minutes</b>, and new plans get month one doubled.</>
          ) : (
            <>A whole year of Clipiro for {NEW_YEAR.totalPct}% less than monthly: an extra {NEW_YEAR.extraPct}% off every yearly plan when you pay with UPI.</>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-5">
          <Link
            href={c.href}
            className={`inline-flex h-14 items-center rounded-2xl px-7 text-lg font-extrabold no-underline transition-transform hover:-translate-y-0.5 ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}
          >
            {c.cta} →
          </Link>
          <div className="flex flex-col gap-1.5">
            <span className={`text-xs font-bold uppercase tracking-[0.08em] ${xmas ? "text-[#cfe3ec]" : "text-[#1d2a10]"}`}><EndsLabel season={season} /></span>
            <Countdown season={season} />
          </div>
        </div>
        {/* Phone: the decor sits under the copy. */}
        <div aria-hidden="true" className={`mx-auto mt-2 ${xmas ? "md:hidden" : "xl:hidden"}`}>
          {xmas ? <ClipTree scale={0.72} /> : <Balloons2027 size={78} />}
        </div>
      </div>
    </section>
  );
}

// ── Garland under the nav on every marketing page ──────────────────────────

const BUNTING = ["text-[#071006]", "text-[#ff4dc4]", "text-[#c8ff55]", "text-[#4ea8ff]", "text-[#ff7a45]"];

/** A thin festive strip hung under the site nav. Absolutely positioned below
 *  the header, so it never changes the header's height. */
export function HolidayGarland() {
  const season = useHolidaySeason();
  if (!season) return null;
  const n = 46;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-full z-[1] h-7 overflow-hidden">
      <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 28">
        <path d="M0 2 Q 12.5 14 25 2 T 50 2 T 75 2 T 100 2" fill="none" stroke={season === "xmas" ? "#2f4a3c" : "#7a9a3a"} strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      </svg>
      {Array.from({ length: n }, (_, i) => {
        const x = (i + 0.5) / n;
        const seg = (x * 4) % 1;
        const y = 2 + 12 * 4 * seg * (1 - seg) * 0.9;
        return season === "xmas" ? (
          <span key={i} className={`${s.light} ${LIGHTS[i % LIGHTS.length]}`} style={{ left: `${x * 100}%`, top: y, width: 8, height: 11, animationDelay: `${(i % 5) * 0.3}s` }} />
        ) : (
          <span key={i} className={`absolute ${s.flag} ${BUNTING[i % BUNTING.length]}`} style={{ left: `calc(${x * 100}% - 9px)`, top: y }} />
        );
      })}
    </div>
  );
}

// ── Pricing page banner ─────────────────────────────────────────────────────

export function HolidayPricingBanner({ term, onTerm, currency }: { term: number; onTerm: (t: number) => void; currency: "INR" | "USD" }) {
  const season = useHolidaySeason();
  if (!season) return null;
  const xmas = season === "xmas";
  const c = COPY[season];
  const yearly = term === 12;
  return (
    <section aria-label={c.label} className="mx-auto mt-8 w-full max-w-[80rem] px-4 md:px-10">
      <div className={`relative flex min-h-[220px] overflow-hidden rounded-3xl font-sans ${xmas ? `${s.xmasCard} text-white` : s.limeSoft}`}>
        {xmas ? <Snowfall count={30} fall={260} /> : <Confetti count={28} fall={260} />}
        <div className="relative z-[1] flex flex-1 flex-col justify-center gap-3 p-6 md:p-8">
          <Pill season={season}>{xmas ? "🎄 Christmas Sale" : "🎉 New Year Sale"}</Pill>
          <h2 className="m-0 text-[28px] font-black leading-tight tracking-[-0.03em] md:text-[40px]">
            {xmas ? <>2× Clip Minutes on <span className="text-[#ffd23f]">every pack</span></> : <>{NEW_YEAR.totalPct}% off a full year of Clipiro</>}
          </h2>
          <p className={`m-0 max-w-[620px] text-[15px] ${xmas ? "text-[#cfe3ec]" : "font-medium text-[#1d2a10]"}`}>
            {xmas
              ? "Every Clip Minutes pack comes with double the minutes, and they never expire. New plans get their first month of minutes doubled. Added automatically at checkout."
              : currency === "INR"
                ? `Extra ${NEW_YEAR.extraPct}% off any yearly plan's first payment when you pay with UPI, on top of the ${NEW_YEAR.yearlyPct}% yearly saving. Applied automatically.`
                : `The extra ${NEW_YEAR.extraPct}% applies to yearly plans paid in INR with UPI. Switch the currency to ₹ INR to see it.`}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-4">
            {xmas ? (
              <a href="#packs" className="inline-flex h-12 items-center rounded-xl bg-[#ffd23f] px-6 font-extrabold text-[#1a1200] no-underline">See the packs ↓</a>
            ) : (
              <button
                type="button"
                onClick={() => { onTerm(12); document.getElementById("plans")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                className="inline-flex h-12 items-center rounded-xl bg-[#071006] px-6 font-extrabold text-[#c8ff55]"
              >
                {yearly ? "Showing yearly prices ↓" : "See yearly prices ↓"}
              </button>
            )}
            <Countdown season={season} small />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden w-[300px] flex-none lg:block">
          {xmas ? <ClipTree scale={0.44} className="absolute bottom-3 right-10" /> : <Balloons2027 size={64} className="absolute bottom-8 right-8" />}
        </div>
      </div>
    </section>
  );
}

// ── Dashboard Home card ─────────────────────────────────────────────────────

export function HolidayDashboardCard() {
  const season = useHolidaySeason();
  const { openBilling } = useBillingOverlay();
  if (!season) return null;
  const xmas = season === "xmas";
  const c = COPY[season];
  return (
    <div className="relative mx-auto max-w-[1120px]">
    <SettledSnow />
    <section aria-label={c.label} className={`relative flex overflow-hidden rounded-[20px] font-sans ${xmas ? `${s.xmasCard} text-white` : s.limeSoft}`}>
      {xmas ? <Snowfall count={28} fall={260} /> : <Confetti count={26} fall={260} />}
      <div className="relative z-[1] flex flex-1 flex-col gap-3 p-6 sm:p-7 md:pr-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <Pill season={season}>{c.label}</Pill>
          <span className={`text-[13px] ${xmas ? "text-[#cfe3ec]" : "text-[#1d2a10]"}`}><EndsLabel season={season} /></span>
        </div>
        <h2 className="m-0 text-2xl font-black leading-tight tracking-[-0.03em] sm:text-[32px]">
          {xmas ? <>Merry Christmas! Your clips, <span className="text-[#ffd23f]">2× the minutes</span></> : <>Happy New Year! {NEW_YEAR.totalPct}% off a full year</>}
        </h2>
        <p className={`m-0 text-[15px] ${xmas ? "text-[#cfe3ec]" : "font-medium text-[#1d2a10]"}`}>
          {xmas
            ? "Every Clip Minutes pack comes with double the minutes, and a new plan's first month is doubled too."
            : `Extra ${NEW_YEAR.extraPct}% off any yearly plan's first payment with UPI. Pro works out to ₹1,319/mo, billed yearly.`}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => openBilling({ view: "plans" })}
            className={`inline-flex h-11 items-center rounded-[10px] px-5 text-[15px] font-extrabold ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}
          >
            {xmas ? "Get 2× minutes" : "See yearly plans"}
          </button>
          <Countdown season={season} small />
        </div>
      </div>
      <div aria-hidden="true" className="relative hidden w-[320px] flex-none md:block">
        {xmas ? <ClipTree scale={0.4} className="absolute bottom-1 right-12" /> : <Balloons2027 size={70} className="absolute bottom-6 right-6" />}
      </div>
    </section>
    </div>
  );
}

// ── Footer band on every marketing page ─────────────────────────────────────

export function HolidayFooterBand() {
  const season = useHolidaySeason();
  if (!season) return null;
  const xmas = season === "xmas";
  const c = COPY[season];
  return (
    <section aria-label={c.label} className={`relative overflow-hidden font-sans ${xmas ? `${s.xmasNight} text-white` : s.lime}`}>
      {xmas ? <Snowfall count={36} fall={240} /> : <Confetti count={32} fall={240} />}
      {xmas && <div aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-10 ${s.snowGround}`} />}
      <div className="relative mx-auto flex w-full max-w-[80rem] flex-col items-start gap-4 px-4 pb-14 pt-10 md:flex-row md:items-center md:justify-between md:px-10">
        <div className="flex flex-col gap-2">
          <span className="text-2xl font-black tracking-[-0.03em] md:text-[34px]">
            {xmas ? "Merry Christmas from Clipiro 🎄" : "Happy New Year from Clipiro 🎉"}
          </span>
          <span className={`text-[15px] ${xmas ? "text-[#cfe3ec]" : "font-medium text-[#1d2a10]"}`}>
            {xmas ? "2× Clip Minutes on every pack · " : `${NEW_YEAR.totalPct}% off a full year · `}<EndsLabel season={season} />
          </span>
        </div>
        <div className="flex items-center gap-6">
          <div aria-hidden="true" className="hidden lg:block">
            {xmas ? <ClipTree scale={0.32} /> : <Balloons2027 size={44} />}
          </div>
          <Link href={c.href} className={`inline-flex h-12 items-center rounded-xl px-6 font-extrabold no-underline ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}>
            {c.cta} →
          </Link>
        </div>
      </div>
    </section>
  );
}

// ── Plans popup strip (PlansModal) ──────────────────────────────────────────

export function HolidayPlansStrip() {
  const season = useHolidaySeason();
  if (!season) return null;
  const xmas = season === "xmas";
  return (
    <section aria-label={COPY[season].label} className={`relative mb-8 flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl px-5 py-4 font-sans sm:px-6 ${xmas ? `${s.xmasCard} text-white` : s.limeSoft}`}>
      {xmas ? <Snowfall count={22} fall={160} /> : <Confetti count={20} fall={160} />}
      <div className="relative flex min-w-0 flex-1 flex-col gap-1.5">
        <Pill season={season}>{COPY[season].label}</Pill>
        <b className="text-lg leading-snug sm:text-xl">
          {xmas ? "Pick a plan: your first month's minutes are doubled" : `Go yearly: ${NEW_YEAR.totalPct}% less than paying monthly`}
        </b>
        <span className={`text-[13px] ${xmas ? "text-[#cfe3ec]" : "font-medium text-[#1d2a10]"}`}>
          {xmas ? "Packs are 2× too. Added at checkout, no code needed." : `Extra ${NEW_YEAR.extraPct}% off the first yearly payment with UPI, in ₹ INR. No code needed.`}
        </span>
      </div>
      <div className="relative">
        <Countdown season={season} small />
      </div>
    </section>
  );
}

// ── Running low on minutes (dashboard Home) ─────────────────────────────────

export function HolidayLowMinutes({ minutes, onDismiss }: { minutes: number; onDismiss: () => void }) {
  const season = useHolidaySeason();
  const { openBilling } = useBillingOverlay();
  if (!season) return null;
  const xmas = season === "xmas";
  return (
    <section aria-label="Running low on Clip Minutes" className={`relative mx-auto flex max-w-[1120px] flex-col gap-1.5 overflow-hidden rounded-[20px] px-6 py-5 font-sans ${xmas ? `${s.xmasCard} text-white` : "bg-surface-2 text-fg ring-1 ring-[#c8ff55]/50"}`}>
      {xmas ? <Snowfall count={16} fall={160} /> : <Confetti count={14} fall={160} />}
      <span className="relative text-xs font-extrabold tracking-[0.14em] opacity-80">
        {minutes === 0 ? "OUT OF FREE CLIP MINUTES" : `RUNNING LOW · ${minutes} MIN LEFT`}
      </span>
      <b className="relative text-xl tracking-[-0.02em] sm:text-[22px]">
        {xmas ? "Running low? Packs are 2× until 26 Dec" : `Running low? Go yearly for ${NEW_YEAR.totalPct}% less`}
      </b>
      <span className="relative text-sm opacity-85">
        {xmas ? "Every Clip Minutes pack comes with double the minutes this week, and they never expire." : "Pro yearly works out to ₹1,319/mo with the New Year Sale: 400 minutes every month."}
      </span>
      <div className="relative mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={() => openBilling({ view: "plans" })}
          className={`h-10 rounded-[10px] px-4 text-sm font-extrabold ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#c8ff55] text-[#071006]"}`}
        >
          {xmas ? "Get 2× minutes" : "See yearly plans"}
        </button>
        <button type="button" onClick={onDismiss} className="h-10 rounded-[10px] px-3 text-sm font-semibold opacity-75 hover:opacity-100">
          Not now
        </button>
      </div>
    </section>
  );
}
