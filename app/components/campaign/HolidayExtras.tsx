"use client";

// Three more sale effects for Christmas and New Year, mounted beside
// HolidayEffects in the root layout. Approved as mockups on 22 Dec 2026.
//
//   Exit offer   desktop, marketing pages: when the mouse leaves through the
//                top of the window, one last offer. Once per sale per visit.
//   Tab title    while the visitor is on another tab, the title alternates
//                between two short lines and the icon wears a hat. Everything
//                goes back the moment they return.
//   Mouse trail  sparkles (Christmas) or confetti (New Year) behind the mouse
//                on marketing pages and dashboard Home, never inside a tool.
//   Badge        the unlock popup for the holiday badge (HolidayBadge.tsx).
//
// All of it is off outside the sales, in the editor and in admin. The trail
// needs a mouse and is off under prefers-reduced-motion.

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOptionalAuthUser } from "@/app/components/AuthContext";
import { CHRISTMAS } from "@/lib/campaigns/black-friday";
import { NEW_YEAR } from "@/lib/campaigns/new-year";
import { inferCurrencyFromLocale } from "@/lib/currency-shared";
import { bfPlanEligibleFor } from "./BlackFriday";
import { Confetti, Countdown, Snowfall, holidayCopy, useHolidaySeason, type HolidaySeason } from "./HolidayDecor";
import { HolidayHat } from "./HolidayHat";
import { useApplyHolidayTheme } from "./holidayTheme";
import s from "./holiday.module.css";

// Only signed-in people in the dashboard can win a badge.
const BadgeUnlock = dynamic(() => import("./HolidayBadge").then((m) => m.BadgeUnlock), { ssr: false });

const QUIET = [/^\/admin/, /^\/dashboard\/editor/, /^\/embed/];

// ── Exit offer ──────────────────────────────────────────────────────────────

/** Give people a moment with the page before the first exit can count. */
const EXIT_ARM_MS = 6000;

function ExitOffer({ season }: { season: HolidaySeason }) {
  const user = useOptionalAuthUser();
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const xmas = season === "xmas";
  // The New Year price is a yearly first payment by UPI: nothing to offer
  // someone already on a paid plan, or paying in dollars.
  const paid = !xmas && !bfPlanEligibleFor(user);

  useEffect(() => {
    if (paid || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (!xmas && inferCurrencyFromLocale(navigator.language) !== "INR") return;
    const KEY = `clipiro:holiday:${season}:exit-offer`;
    const armedAt = performance.now() + EXIT_ARM_MS;
    const onOut = (e: MouseEvent) => {
      if (e.relatedTarget || e.clientY > 0 || performance.now() < armedAt) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      try {
        if (window.sessionStorage.getItem(KEY) === "1") return;
        window.sessionStorage.setItem(KEY, "1");
      } catch { /* private mode: at most once per page load, below */ }
      document.removeEventListener("mouseout", onOut);
      setOpen(true);
    };
    document.addEventListener("mouseout", onOut);
    return () => document.removeEventListener("mouseout", onOut);
  }, [season, xmas, paid]);

  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); back?.focus?.(); };
  }, [open]);

  if (!open) return null;
  const close = () => setOpen(false);
  return (
    <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/70 p-5" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="holiday-exit-title"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[540px] rounded-[28px] px-7 pb-7 pt-8 text-center font-sans shadow-[0_40px_100px_rgba(0,0,0,0.7)] sm:px-10 ${s.drop} ${xmas ? `${s.exitRed} text-white` : "bg-[#c8ff55] text-[#071006]"}`}
      >
        <div className="absolute inset-0 overflow-hidden rounded-[28px]">
          {xmas ? <Snowfall count={24} fall={560} /> : <Confetti count={24} fall={560} />}
        </div>
        <button ref={closeRef} type="button" onClick={close} aria-label="Close" className="absolute right-4 top-4 z-[2] flex h-10 w-10 items-center justify-center rounded-full bg-black/20 text-xl hover:bg-black/30">×</button>
        <div className="relative flex flex-col items-center">
          <span className="-mt-[88px]"><HolidayHat kind={season} size={104} /></span>
          <h2 id="holiday-exit-title" className="m-0 mt-2.5 text-[34px] font-extrabold leading-none tracking-[-0.04em] sm:text-[44px]">
            {xmas ? "Leaving 300 minutes behind?" : "Pro for ₹1,319 a month"}
          </h2>
          <p className="mx-auto mb-5 mt-3.5 max-w-[38ch] text-[17px] leading-normal opacity-90">
            {xmas
              ? "Buy the 300-minute pack and we add another 300. They never expire."
              : "That’s ₹15,833 for your whole first year, with the New Year offer applied at checkout when you pay with UPI."}
          </p>
          <Countdown season={season} />
          <Link
            href={holidayCopy(season).href}
            onClick={close}
            className={`mt-6 inline-flex h-14 items-center rounded-2xl px-7 text-lg font-extrabold no-underline ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}
          >
            {xmas ? "Get 600 minutes" : `Claim ${NEW_YEAR.totalPct}% off`}
          </Link>
          <button type="button" onClick={close} className="mt-3.5 min-h-10 px-3 text-[15px] underline opacity-80 hover:opacity-100">No thanks</button>
        </div>
      </div>
    </div>
  );
}

// ── Tab title and icon while they're away ───────────────────────────────────

const AWAY: Record<HolidaySeason, [string, string]> = {
  xmas: [`🎁 2× minutes ends ${CHRISTMAS.endLabel}`, "🎄 Your clips miss you"],
  ny: [`🎉 ${NEW_YEAR.totalPct}% off ends ${NEW_YEAR.endLabel}`, "✨ New year, new clips"],
};
const AWAY_ICON: Record<HolidaySeason, string> = {
  xmas: '<path d="M14 26C18 12 34 6 46 14c5 3 6 9 6 12z" fill="#e0261b"/><rect x="10" y="24" width="42" height="9" rx="4.5" fill="#fff"/><circle cx="53" cy="24" r="6" fill="#fff"/>',
  ny: '<path d="M32 2l13 28H19z" fill="#c8ff55"/><path d="M25 17h14l3 6H22z" fill="#ff4dc4"/><circle cx="32" cy="4" r="4" fill="#ffd23f"/>',
};

function useTabTitle(season: HolidaySeason | null) {
  useEffect(() => {
    if (!season) return;
    const lines = AWAY[season];
    let original: string | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let icon: HTMLLinkElement | null = null;

    const back = () => {
      if (timer) clearInterval(timer);
      timer = null;
      icon?.remove();
      icon = null;
      // Only undo our own titles: the page may have navigated meanwhile.
      if (original !== null && lines.includes(document.title)) document.title = original;
      original = null;
    };
    const away = () => {
      if (timer) return;
      original = document.title;
      let n = 0;
      const tick = () => {
        // The page changed its own title while hidden: that is the one to restore.
        if (n > 0 && !lines.includes(document.title)) original = document.title;
        document.title = lines[n % 2];
        // Two minutes of alternating, then settle on the offer.
        if (++n > 61 && timer) { document.title = lines[0]; clearInterval(timer); }
      };
      timer = setInterval(tick, 2000);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="20" width="52" height="42" rx="13" fill="#0b1210"/><path d="M25 30l20 11-20 11z" fill="none" stroke="#20d68a" stroke-width="5" stroke-linejoin="round"/>${AWAY_ICON[season]}</svg>`;
      icon = document.createElement("link");
      icon.rel = "icon";
      icon.type = "image/svg+xml";
      icon.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      document.head.appendChild(icon);
    };
    const onChange = () => (document.hidden ? away() : back());
    document.addEventListener("visibilitychange", onChange);
    return () => { document.removeEventListener("visibilitychange", onChange); back(); };
  }, [season]);
}

// ── Mouse trail ─────────────────────────────────────────────────────────────

const SPARKLE = ["#ffd23f", "#a8e4ff", "#ffffff", "#ffffff", "#ffffff"];
const PAPER = ["#c8ff55", "#ff4dc4", "#4ea8ff", "#ff7a45", "#ffffff"];

function Trail({ season }: { season: HolidaySeason }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const colors = season === "xmas" ? SPARKLE : PAPER;
    let bits: { x: number; y: number; vx: number; vy: number; life: number; fade: number; r: number; a: number; spin: number; k: number }[] = [];
    let raf = 0;
    let px = -1, py = -1;

    const size = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
    const star = (r: number) => {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const q = i % 2 ? r * 0.28 : r, a = (i * Math.PI) / 4;
        g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
      }
      g.closePath();
      g.fill();
    };
    // Runs only while something is in the air.
    const step = () => {
      g.clearRect(0, 0, canvas.width, canvas.height);
      bits = bits.filter((p) => p.life > 0);
      for (const p of bits) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.035; p.vx *= 0.985; p.life -= p.fade; p.a += p.spin;
        g.save();
        g.globalAlpha = Math.max(0, p.life) * 0.9;
        g.translate(p.x, p.y);
        g.rotate(p.a);
        g.fillStyle = colors[p.k];
        if (season === "xmas") star(p.r * (0.5 + p.life * 0.7));
        else g.fillRect(-p.r * 0.6, -p.r * 0.3, p.r * 1.2, p.r * 0.6);
        g.restore();
      }
      raf = bits.length ? requestAnimationFrame(step) : 0;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || Math.hypot(e.clientX - px, e.clientY - py) < 14) return;
      px = e.clientX; py = e.clientY;
      for (let i = 0; i < 2 && bits.length < 120; i++) {
        const a = Math.random() * 6.3, v = Math.random() * 1.3;
        bits.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.3, life: 1, fade: 0.02 + Math.random() * 0.02, r: 3 + Math.random() * 5, a: Math.random() * 3, spin: (Math.random() - 0.5) * 0.25, k: Math.floor(Math.random() * 5) });
      }
      if (!raf) raf = requestAnimationFrame(step);
    };
    size();
    window.addEventListener("resize", size);
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      window.removeEventListener("pointermove", onMove);
    };
  }, [season]);
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[89]" />;
}

// ── The layer ───────────────────────────────────────────────────────────────

export default function HolidayExtras() {
  const season = useHolidaySeason();
  const pathname = usePathname() ?? "/";
  const active = QUIET.some((re) => re.test(pathname)) ? null : season;
  useApplyHolidayTheme(active);
  useTabTitle(active);
  if (!active) return null;
  const inApp = pathname.startsWith("/dashboard");
  const paying = /^\/checkout/.test(pathname);
  return (
    <>
      {(!inApp || pathname === "/dashboard") && !paying && <Trail key={active} season={active} />}
      {!inApp && !paying && <ExitOffer season={active} />}
      {inApp && <BadgeUnlock />}
    </>
  );
}
