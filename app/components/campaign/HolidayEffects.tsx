"use client";

// Site-wide sale effects for the Christmas and New Year sales, mounted once in
// the root layout. Approved from the playground canvas on 22 Dec 2026.
//
//   Click bursts   every click throws snow sparkles (Christmas) or confetti
//                  (New Year) at the cursor
//   Slide-in offer a short offer slides in on a page visit, at most three a
//                  session, never on pricing or checkout
//   Gift button    bottom-left (tablet and up); opens a gift-box popup, with
//                  the switch for the optional jingle (off by default)
//   Phone bar      a sticky offer bar on marketing pages on phones
//   Celebration    celebrateHoliday("…") showers the screen (clips ready)
//   Fireworks      a countdown in the last seconds of 2026 and fireworks with
//                  "Happy 2027" on 1 Jan (once a session); ?fireworks=1 previews
//
// Everything is off outside the sales, in the editor and in admin, and motion
// is skipped under prefers-reduced-motion (offers still show, still).

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOptionalAuthUser } from "@/app/components/AuthContext";
import { PLANS_HREF } from "@/app/components/billing/BillingOverlayContext";
import { NEW_YEAR } from "@/lib/campaigns/new-year";
import { SIGN_IN_PAGES, holidayCopy, useHolidayLastDay, useHolidaySeason, type HolidaySeason } from "./HolidayDecor";
import { playJingle, setHolidaySound, useHolidaySound } from "./holidaySound";
import s from "./holiday.module.css";

const CELEBRATE_EVENT = "clipiro:holiday-celebrate";

/** Shower the screen and say `title` — e.g. when AutoClip's clips are ready.
 *  Does nothing outside the sales. */
export function celebrateHoliday(title: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CELEBRATE_EVENT, { detail: { title } }));
}

const QUIET = [/^\/admin/, /^\/dashboard\/editor/, /^\/embed/, SIGN_IN_PAGES];
const NO_OFFERS = [/^\/pricing/, /^\/checkout/, /billing/];

const CONFETTI_BG = ["bg-[#c8ff55]", "bg-[#ff4dc4]", "bg-[#4ea8ff]", "bg-[#ff7a45]", "bg-[#ffd23f]", "bg-white/95"];
const SNOW_BG = ["bg-white/95", "bg-white/95", "bg-[#ffd23f]"];

function seeded(n: number, seed: number): number[] {
  const out: number[] = [];
  let x = seed % 2147483647 || 1;
  for (let i = 0; i < n; i++) {
    x = (x * 16807) % 2147483647;
    out.push(x / 2147483647);
  }
  return out;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => setReduced(mq.matches);
    const t = setTimeout(set, 0);
    mq.addEventListener("change", set);
    return () => { clearTimeout(t); mq.removeEventListener("change", set); };
  }, []);
  return reduced;
}

const OFFERS: Record<HolidaySeason, { title: string; text: string }[]> = {
  xmas: [
    { title: "Your Christmas gift is waiting", text: "Every Clip Minutes pack is 2× until 26 Dec." },
    { title: "Double minutes, same price", text: "Bonus minutes never expire. No code needed." },
    { title: "New plan? Month 1 doubled", text: "Creator, Pro or Agency, this week only." },
  ],
  ny: [
    { title: `${NEW_YEAR.totalPct}% off a full year`, text: `Extra ${NEW_YEAR.extraPct}% off yearly plans until 5 Jan.` },
    { title: "Start 2027 for less", text: "Pro works out to ₹1,319/mo, billed yearly." },
    { title: "Party price ends 5 Jan", text: "Applied automatically when you pay with UPI." },
  ],
};
const LAST_DAY_OFFER: Record<HolidaySeason, { title: string; text: string }> = {
  xmas: { title: "Last day of 2× minutes", text: "The Christmas Sale ends tonight, 11:59 PM IST." },
  ny: { title: `Last day for ${NEW_YEAR.totalPct}% off`, text: "The New Year Sale ends tonight, 11:59 PM IST." },
};

export function GiftIcon({ season, size = 30 }: { season: HolidaySeason; size?: number }) {
  const xmas = season === "xmas";
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 70 70">
      <rect x="8" y="30" width="54" height="34" rx="4" fill={xmas ? "#20d68a" : "#ff4dc4"} />
      <rect x="5" y="22" width="60" height="12" rx="3" fill={xmas ? "#36e39d" : "#ff7ad6"} />
      <rect x="31" y="22" width="8" height="42" fill={xmas ? "#ffd23f" : "#071006"} />
      <path d="M35 22 C 22 6, 10 12, 20 22 Z M35 22 C 48 6, 60 12, 50 22 Z" fill={xmas ? "#ffd23f" : "#071006"} />
    </svg>
  );
}

// ── Click bursts ────────────────────────────────────────────────────────────

interface Burst { id: number; x: number; y: number; season: HolidaySeason }

function BurstView({ b }: { b: Burst }) {
  const r = seeded(54, b.id * 97 + 13);
  const xmas = b.season === "xmas";
  return (
    <>
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2 + r[i] * 0.4;
        const d = 50 + r[i + 16] * 70;
        const size = xmas ? 4 + r[i + 32] * 6 : 5 + r[i + 32] * 5;
        const bg = xmas ? SNOW_BG[i % SNOW_BG.length] : CONFETTI_BG[i % CONFETTI_BG.length];
        return (
          <span
            key={i}
            className={`${s.particle} ${bg} ${xmas ? s.sparkle : "rounded-[2px]"}`}
            style={{
              left: b.x, top: b.y, width: size, height: xmas ? size : size * 1.8,
              ["--dx" as string]: `${Math.cos(a) * d}px`,
              ["--dy" as string]: `${Math.sin(a) * d + 26}px`,
              ["--rot" as string]: `${r[i] * 540}deg`,
            } as CSSProperties}
          />
        );
      })}
    </>
  );
}

// ── Celebration shower ──────────────────────────────────────────────────────

function Shower({ season, seed }: { season: HolidaySeason; seed: number }) {
  const r = seeded(300, seed);
  const xmas = season === "xmas";
  return (
    <>
      {Array.from({ length: 100 }, (_, i) => {
        const a = r[i], b = r[i + 100], c = r[i + 200];
        return (
          <span
            key={i}
            className={`${s.shower} ${xmas ? `${s.sparkle} bg-white/95` : `rounded-[2px] ${CONFETTI_BG[i % CONFETTI_BG.length]}`}`}
            style={{
              left: `${a * 100}%`,
              width: xmas ? 4 + b * 8 : 6 + b * 6, height: xmas ? 4 + b * 8 : 12 + c * 10,
              opacity: xmas ? 0.5 + c * 0.5 : 1,
              animationDuration: `${1.6 + b * 1.3}s`, animationDelay: `${c * 0.6}s`,
              ["--spin" as string]: `${400 + b * 500}deg`,
            } as CSSProperties}
          />
        );
      })}
    </>
  );
}

// ── Fireworks ───────────────────────────────────────────────────────────────

const NY_MIDNIGHT = Date.parse("2027-01-01T00:00:00+05:30");
const SPARK_COLORS = ["text-[#c8ff55]", "text-[#ff4dc4]", "text-[#4ea8ff]", "text-[#ffd23f]", "text-[#ff7a45]", "text-[#20d68a]"];

interface Rocket { id: number; x: number; y: number }
interface Shell { id: number; x: number; y: number; color: string; big: number }

function Fireworks({ countFrom, onClose, ctaHref }: { countFrom: number; onClose: () => void; ctaHref: string }) {
  const [count, setCount] = useState(countFrom);
  const [rockets, setRockets] = useState<Rocket[]>([]);
  const [shells, setShells] = useState<Shell[]>([]);
  const n = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); }, []);

  const fire = useCallback((x: number, y: number) => {
    const id = ++n.current;
    setRockets((rs) => [...rs, { id, x, y }]);
    later(() => {
      const r = seeded(2, id * 131 + 9);
      setRockets((rs) => rs.filter((k) => k.id !== id));
      setShells((ss) => [...ss, { id, x, y, color: SPARK_COLORS[id % SPARK_COLORS.length], big: 80 + r[0] * 90 }]);
      later(() => setShells((ss) => ss.filter((k) => k.id !== id)), 1600);
    }, 550);
  }, [later]);

  const salvo = useCallback((k: number) => {
    const r = seeded(k * 2, (Date.now() % 100000) + 1);
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = 0; i < k; i++) later(() => fire(w * (0.12 + r[i] * 0.76), h * (0.12 + r[i + k] * 0.35)), i * 260);
  }, [fire, later]);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  // Count down, then the show; the overlay closes itself after a while.
  useEffect(() => {
    if (count > 0) {
      const t = setTimeout(() => setCount((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
    salvo(10);
    const t2 = setTimeout(() => salvo(8), 1600);
    const t3 = setTimeout(onClose, 12_000);
    return () => { clearTimeout(t2); clearTimeout(t3); };
  }, [count, salvo, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-label="Happy New Year"
      className={`fixed inset-0 z-[95] cursor-crosshair overflow-hidden font-sans text-white ${s.sky}`}
      onClick={(e) => fire(e.clientX, e.clientY)}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {rockets.map((k) => (
          <span key={k.id} className={s.rocket} style={{ left: k.x, top: window.innerHeight, ["--h" as string]: `${k.y - window.innerHeight}px` } as CSSProperties} />
        ))}
        {shells.map((sh) => {
          const r = seeded(92, sh.id * 7 + 3);
          return (
            <div key={sh.id} className={`absolute ${sh.color}`} style={{ left: sh.x, top: sh.y }}>
              {Array.from({ length: 46 }, (_, i) => {
                const a = (i / 46) * Math.PI * 2 + r[i] * 0.1;
                const d = sh.big * (0.55 + r[i + 46] * 0.45);
                return <span key={i} className={s.spark} style={{ ["--dx" as string]: `${Math.cos(a) * d}px`, ["--dy" as string]: `${Math.sin(a) * d}px` } as CSSProperties} />;
              })}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        className="absolute right-4 top-4 z-[1] flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-2xl hover:bg-white/20"
        aria-label="Close"
      >
        ×
      </button>
      <div className="pointer-events-none absolute inset-x-0 top-[26%] flex flex-col items-center gap-4 px-4 text-center">
        {count > 0 ? (
          <>
            <span className="text-sm font-extrabold tracking-[0.2em] text-[#9aa49f] md:text-lg">31 DEC · 11:59 PM IST</span>
            <b key={count} className={`text-[120px] font-black leading-none text-[#c8ff55] md:text-[200px] ${s.tick}`}>{count}</b>
          </>
        ) : (
          <>
            <span className="text-sm font-extrabold tracking-[0.2em] text-[#c8ff55] md:text-lg">1 JAN · MIDNIGHT</span>
            <h2 className={`m-0 text-[64px] font-black leading-[0.95] tracking-[-0.03em] md:text-[128px] ${s.happy}`}>
              HAPPY <span className="text-[#c8ff55]">2027</span>
            </h2>
            <p className="m-0 text-base text-[#cfd8d3] md:text-[22px]">New Year Sale: {NEW_YEAR.totalPct}% off a full year of Clipiro, ends {NEW_YEAR.endLabel}</p>
            <Link
              href={ctaHref}
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              className="pointer-events-auto mt-2 inline-flex h-14 items-center rounded-2xl bg-[#c8ff55] px-7 text-lg font-extrabold text-[#071006] no-underline"
            >
              Start 2027 with {NEW_YEAR.totalPct}% off →
            </Link>
            <span className="text-xs text-[#9aa49f]">Click the sky for more fireworks</span>
          </>
        )}
      </div>
    </div>
  );
}

/** When to show the fireworks: the last 10 s of 2026 counting down, or once a
 *  session on 1 Jan (IST). ?fireworks=1 previews (dev, or admins). */
function useFireworksMoment(enabled: boolean): { show: boolean; countFrom: number; close: () => void } {
  const user = useOptionalAuthUser();
  const [state, setState] = useState<{ show: boolean; countFrom: number }>({ show: false, countFrom: 0 });
  const KEY = "clipiro:ny27:fireworks-seen";
  useEffect(() => {
    if (!enabled) return;
    const previewAllowed = process.env.NODE_ENV !== "production" || user?.role === "ADMIN";
    const flag = new URLSearchParams(window.location.search).get("fireworks");
    let seen = false;
    try { seen = window.sessionStorage.getItem(KEY) === "1"; } catch { /* private mode */ }
    const check = () => {
      const now = Date.now();
      if (flag === "1" && previewAllowed) return setState({ show: true, countFrom: 5 });
      if (seen) return;
      const toMidnight = NY_MIDNIGHT - now;
      if (toMidnight > 0 && toMidnight <= 10_000) return setState({ show: true, countFrom: Math.ceil(toMidnight / 1000) });
      if (toMidnight <= 0 && toMidnight > -86_400_000) return setState({ show: true, countFrom: 0 });
    };
    const first = setTimeout(check, 1200);
    // On New Year's Eve, keep an eye on the clock for the last seconds.
    const toMidnight = NY_MIDNIGHT - Date.now();
    const eve = toMidnight > 10_000 && toMidnight < 3_600_000 ? setTimeout(check, toMidnight - 10_000) : null;
    return () => { clearTimeout(first); if (eve) clearTimeout(eve); };
  }, [enabled, user?.role]);
  const close = useCallback(() => {
    try { window.sessionStorage.setItem(KEY, "1"); } catch { /* private mode */ }
    setState({ show: false, countFrom: 0 });
  }, []);
  return { ...state, close };
}

// ── The layer ───────────────────────────────────────────────────────────────

export default function HolidayEffects() {
  const season = useHolidaySeason();
  const pathname = usePathname() ?? "/";
  const quiet = QUIET.some((re) => re.test(pathname));
  const active = season !== null && !quiet;
  const lastDay = useHolidayLastDay(season);
  const reduced = useReducedMotion();
  const inApp = pathname.startsWith("/dashboard");
  const href = season ? (inApp ? PLANS_HREF : holidayCopy(season).href) : "/pricing";

  // Click bursts
  const [bursts, setBursts] = useState<Burst[]>([]);
  const nextId = useRef(1);
  const lastBurst = useRef(0);
  useEffect(() => {
    if (!active || reduced || !season) return;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const now = performance.now();
      if (now - lastBurst.current < 120) return;
      lastBurst.current = now;
      const id = nextId.current++;
      setBursts((bs) => [...bs.slice(-5), { id, x: e.clientX, y: e.clientY, season }]);
      setTimeout(() => setBursts((bs) => bs.filter((b) => b.id !== id)), 1000);
    };
    document.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    return () => document.removeEventListener("pointerdown", onDown, { capture: true });
  }, [active, reduced, season]);

  // Slide-in offer on a page visit
  const [offer, setOffer] = useState<{ id: number; title: string; text: string } | null>(null);
  useEffect(() => {
    if (!active || !season || NO_OFFERS.some((re) => re.test(pathname))) return;
    const KEY = `clipiro:holiday:${season}:offers-shown`;
    let shown = 0;
    try { shown = Number(window.sessionStorage.getItem(KEY) ?? 0); } catch { /* private mode */ }
    if (shown >= 3) return;
    const t = setTimeout(() => {
      const o = lastDay && shown === 0 ? LAST_DAY_OFFER[season] : OFFERS[season][shown % OFFERS[season].length];
      try { window.sessionStorage.setItem(KEY, String(shown + 1)); } catch { /* private mode */ }
      setOffer({ id: Date.now(), ...o });
    }, 2500);
    return () => clearTimeout(t);
  }, [active, season, pathname, lastDay]);
  useEffect(() => {
    if (!offer) return;
    const t = setTimeout(() => setOffer(null), 7000);
    return () => clearTimeout(t);
  }, [offer]);

  // Gift popup
  const [giftOpen, setGiftOpen] = useState(false);
  const sound = useHolidaySound();
  useEffect(() => {
    if (!giftOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setGiftOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [giftOpen]);

  // Phone sticky bar (marketing pages)
  const [barOpen, setBarOpen] = useState(false);
  useEffect(() => {
    if (!active || inApp || !season || NO_OFFERS.some((re) => re.test(pathname))) return;
    let dismissed = false;
    try { dismissed = window.sessionStorage.getItem(`clipiro:holiday:${season}:bar-closed`) === "1"; } catch { /* private mode */ }
    if (dismissed) return;
    const t = setTimeout(() => setBarOpen(true), 1500);
    return () => { clearTimeout(t); setBarOpen(false); };
  }, [active, inApp, season, pathname]);
  const closeBar = () => {
    setBarOpen(false);
    try { window.sessionStorage.setItem(`clipiro:holiday:${season}:bar-closed`, "1"); } catch { /* private mode */ }
  };

  // Celebration
  const [party, setParty] = useState<{ id: number; title: string } | null>(null);
  useEffect(() => {
    if (!season) return;
    const on = (e: Event) => {
      const title = (e as CustomEvent<{ title?: string }>).detail?.title ?? "";
      setParty({ id: Date.now(), title });
    };
    window.addEventListener(CELEBRATE_EVENT, on);
    return () => window.removeEventListener(CELEBRATE_EVENT, on);
  }, [season]);
  useEffect(() => {
    if (!party) return;
    const t = setTimeout(() => setParty(null), 4200);
    return () => clearTimeout(t);
  }, [party]);

  const fireworks = useFireworksMoment(active && !reduced);

  if (!active || !season) return null;
  const xmas = season === "xmas";
  const theme = xmas ? "bg-gradient-to-br from-[#071a2b] to-[#0f3a2a] text-white ring-1 ring-white/15" : "bg-[#c8ff55] text-[#071006]";

  return (
    <>
      <div aria-hidden="true" className={s.burstLayer}>
        {bursts.map((b) => <BurstView key={b.id} b={b} />)}
        {party && !reduced && <Shower key={party.id} season={season} seed={party.id % 100000} />}
      </div>

      {/* Slide-in offer, or the celebration note */}
      <div className="fixed bottom-24 left-4 z-[91] flex max-w-[calc(100vw-2rem)] flex-col gap-2 md:bottom-28 md:left-6 md:max-w-[360px]" aria-live="polite">
        {party?.title && (
          <div key={`p${party.id}`} className={`flex items-center gap-3 rounded-2xl px-4 py-3.5 font-sans shadow-[0_18px_40px_rgba(0,0,0,0.5)] ${s.toast} ${theme}`}>
            <GiftIcon season={season} size={28} />
            <b className="text-[15px]">{party.title}</b>
          </div>
        )}
        {offer && (
          <div key={offer.id} className={`relative flex items-center gap-3 rounded-2xl py-3.5 pl-4 pr-10 font-sans shadow-[0_18px_40px_rgba(0,0,0,0.5)] ${s.toast} ${theme}`}>
            <GiftIcon season={season} size={28} />
            <Link href={href} onClick={() => setOffer(null)} className="min-w-0 text-inherit no-underline">
              <b className="block text-[15px]">{offer.title}</b>
              <span className="text-[13px] opacity-85">{offer.text}</span>
            </Link>
            <button type="button" onClick={() => setOffer(null)} aria-label="Dismiss" className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-lg opacity-70 hover:opacity-100">×</button>
          </div>
        )}
      </div>

      {/* Gift button */}
      <button
        type="button"
        onClick={() => { playJingle(season); setGiftOpen(true); }}
        aria-label={xmas ? "Open your Christmas gift" : "Open your New Year deal"}
        className={`fixed bottom-6 left-6 z-[91] hidden h-16 w-16 items-center justify-center rounded-full shadow-[0_16px_36px_rgba(0,0,0,0.5)] md:flex ${xmas ? s.redGift : "bg-[#c8ff55]"} ${lastDay ? s.urgent : ""}`}
      >
        <span className={s.gift}><GiftIcon season={season} size={36} /></span>
      </button>

      {giftOpen && (
        <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/75 p-5" onClick={() => setGiftOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={xmas ? "Your Christmas gift" : "Your New Year deal"}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[460px] rounded-[28px] p-7 text-center font-sans ${s.pop} ${xmas ? "bg-gradient-to-b from-[#071a2b] to-[#0f3a2a] text-white ring-1 ring-white/15" : "bg-surface-1 text-fg ring-2 ring-[#c8ff55]"}`}
          >
            <div aria-hidden="true" className="relative mx-auto h-[140px] w-[170px]">
              <div className={`absolute bottom-0 left-[10px] h-[96px] w-[150px] rounded-[10px] ${xmas ? s.giftBox : s.giftBoxNy}`} />
              <div className={`absolute bottom-[88px] left-0 h-[28px] w-[170px] rounded-lg ${s.lid} ${xmas ? s.giftLid : s.giftLidNy}`} />
              <div className={`absolute bottom-0 left-[73px] h-[116px] w-6 ${xmas ? "bg-[#ffd23f]" : "bg-[#c8ff55]"}`} />
            </div>
            <p className={`m-0 mt-3 text-[13px] font-extrabold tracking-[0.14em] ${lastDay ? "text-[#ff3b30]" : xmas ? "text-[#ff8a80]" : "text-[#c8ff55]"}`}>
              {lastDay ? "LAST DAY · ENDS TONIGHT" : xmas ? "YOUR CHRISTMAS GIFT" : "YOUR NEW YEAR DEAL"}
            </p>
            <h2 className="m-0 mt-1.5 text-[38px] font-black tracking-[-0.03em]">{xmas ? "2× Clip Minutes" : `${NEW_YEAR.totalPct}% off a year`}</h2>
            <p className="m-0 mb-5 mt-2.5 text-[15px] leading-relaxed opacity-85">
              {xmas
                ? "Every Clip Minutes pack comes with double the minutes until 26 Dec, and they never expire. New plans get month one doubled. No code needed."
                : `Extra ${NEW_YEAR.extraPct}% off any yearly plan's first payment with UPI, on top of the ${NEW_YEAR.yearlyPct}% yearly saving. Until ${NEW_YEAR.endLabel}.`}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <Link
                href={href}
                onClick={() => setGiftOpen(false)}
                className={`inline-flex h-12 items-center rounded-xl px-6 font-extrabold no-underline ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#c8ff55] text-[#071006]"}`}
              >
                {holidayCopy(season).cta} →
              </Link>
              <button type="button" onClick={() => setGiftOpen(false)} className={`h-12 rounded-xl px-5 font-bold ring-1 hover:bg-white/5 ${xmas ? "ring-white/25" : "ring-line-strong"}`}>
                Maybe later
              </button>
            </div>
            <button
              type="button"
              aria-pressed={sound}
              onClick={() => setHolidaySound(!sound)}
              className="mt-4 inline-flex min-h-10 items-center gap-2.5 rounded-full bg-white/10 px-4 text-[13px] font-bold hover:bg-white/15"
            >
              <span aria-hidden="true" className="flex h-4 items-center gap-[3px]">
                {[0.5, 0.8, 0.65, 0.9].map((d) => (
                  <span key={d} className={`h-4 w-[3px] rounded-full bg-current ${sound ? s.eq : "scale-y-[.2]"}`} style={{ animationDuration: `${d}s` }} />
                ))}
              </span>
              {sound ? "Jingle on" : "Jingle off"}
            </button>
          </div>
        </div>
      )}

      {/* Phone sticky bar */}
      {barOpen && (
        <div role="region" aria-label={holidayCopy(season).label} className={`fixed inset-x-2.5 bottom-3 z-[91] flex items-center gap-2.5 rounded-[18px] py-2.5 pl-3 pr-2.5 font-sans shadow-[0_-6px_30px_rgba(0,0,0,0.5)] md:hidden ${s.barUp} ${xmas ? `${s.xmasBar} text-white` : "bg-[#c8ff55] text-[#071006]"}`}>
          <span className={`flex h-10 w-10 flex-none items-center justify-center rounded-xl ${xmas ? "bg-white/15" : "bg-[#071006]/10"}`}>
            <span className={s.gift}><GiftIcon season={season} size={28} /></span>
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-[15px]">{lastDay ? (xmas ? "2× minutes ends tonight" : `${NEW_YEAR.totalPct}% off ends tonight`) : xmas ? "2× minutes, ends 26 Dec" : `${NEW_YEAR.totalPct}% off yearly, ends ${NEW_YEAR.endLabel}`}</b>
            <span className="block truncate text-xs opacity-80">{xmas ? "Every Clip Minutes pack doubled" : "Pro: ₹1,319/mo billed yearly"}</span>
          </span>
          <Link href={href} className={`flex-none rounded-xl px-3.5 py-2 text-sm font-extrabold no-underline ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}>
            {xmas ? "Get 2×" : "Claim"}
          </Link>
          <button type="button" onClick={closeBar} aria-label="Close offer" className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-black/15 text-lg">×</button>
        </div>
      )}

      {fireworks.show && <Fireworks countFrom={fireworks.countFrom} onClose={fireworks.close} ctaHref={inApp ? PLANS_HREF : "/pricing?billing=yearly#plans"} />}
    </>
  );
}
