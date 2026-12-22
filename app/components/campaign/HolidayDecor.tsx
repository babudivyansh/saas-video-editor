"use client";

// Christmas Sale + New Year Sale decor: a festive banner above the homepage
// hero and a decorated offer card on dashboard Home. Same placement as the
// Diwali launch pieces (LaunchHeroBanner, DashboardOfferCard).
//
// Which season shows comes from the sales themselves: Christmas while the 2×
// minutes sale named XMAS26 is live (lib/campaigns/black-friday.ts), New Year
// while the yearly offer is live and configured (lib/campaigns/new-year.ts).
// The existing previews work here too: ?bfPreview=live shows Christmas,
// ?nyPreview=live shows New Year (dev, or admins on prod).
//
// Emerald system first: the dark ground, type and primary button are the
// app's own. The season adds its accents on top: red, gold and snow for
// Christmas; lime, gold and confetti for New Year.

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useBillingOverlay } from "@/app/components/billing/BillingOverlayContext";
import { CHRISTMAS, currentMinutesSale } from "@/lib/campaigns/black-friday";
import { NEW_YEAR } from "@/lib/campaigns/new-year";
import { useBlackFridayLive } from "./BlackFriday";
import { useNewYearLive } from "./NewYear";
import s from "./holiday.module.css";

export type HolidaySeason = "xmas" | "ny";

export function useHolidaySeason(): HolidaySeason | null {
  const minutesSaleLive = useBlackFridayLive();
  const nyLive = useNewYearLive();
  if (minutesSaleLive && currentMinutesSale().code === CHRISTMAS.code) return "xmas";
  if (nyLive) return "ny";
  return null;
}

/** Days/hours/minutes left until `endsAt`. Null until mounted, so the server
 *  HTML and the first client render agree. */
function useCountdown(endsAt: number): { k: string; v: string }[] | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return null;
  const left = Math.max(0, endsAt - now);
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  return [
    { k: "days", v: String(d) },
    { k: "hrs", v: String(h).padStart(2, "0") },
    { k: "min", v: String(m).padStart(2, "0") },
  ];
}

// ── Decor pieces ────────────────────────────────────────────────────────────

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

export function Snowfall({ count = 46, height = 420, className = "" }: { count?: number; height?: number; className?: string }) {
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
              left: `${r[i * 3 + 1] * 100}%`,
              width: size,
              height: size,
              opacity: 0.25 + r[i * 3 + 2] * 0.55,
              animationDuration: `${7 + r[i * 3] * 9}s`,
              animationDelay: `${-r[i * 3 + 2] * 12}s`,
              ["--fall" as string]: `${height}px`,
            } as CSSProperties}
          />
        );
      })}
    </div>
  );
}

const BULB_COLORS = ["#ff5a52", "#ffd23f", "#20d68a", "#4ea8ff", "#ff9ad5"];

/** A sagging wire of twinkling bulbs across the top edge. */
export function StringLights({ bulbs = 22, className = "" }: { bulbs?: number; className?: string }) {
  const w = 1000;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} 44`} preserveAspectRatio="none" className={`pointer-events-none ${className}`}>
      <path d={`M0 6 ${Array.from({ length: 5 }, (_, i) => `Q ${(i + 0.5) * (w / 5)} 30 ${(i + 1) * (w / 5)} 6`).join(" ")}`} fill="none" stroke="#2f4a3c" strokeWidth="2" />
      {Array.from({ length: bulbs }, (_, i) => {
        const x = ((i + 0.5) / bulbs) * w;
        const seg = (x % (w / 5)) / (w / 5);
        const y = 6 + 24 * 4 * seg * (1 - seg) * 0.95;
        const c = BULB_COLORS[i % BULB_COLORS.length];
        return (
          <g key={i} className={s.bulb} style={{ color: c, animationDelay: `${(i % 5) * 0.32}s` }}>
            <rect x={x - 2.5} y={y} width="5" height="4" rx="1" fill="#55705f" />
            <ellipse cx={x} cy={y + 10} rx="4.5" ry="7" fill={c} />
          </g>
        );
      })}
    </svg>
  );
}

/** A bauble on a string. */
export function Ornament({ color = "#ff5a52", size = 44, string = 60, delay = 0, className = "", style }: { color?: string; size?: number; string?: number; delay?: number; className?: string; style?: CSSProperties }) {
  return (
    <div aria-hidden="true" className={`${s.sway} ${className}`} style={{ animationDelay: `${delay}s`, ...style }}>
      <svg width={size} height={string + size + 8} viewBox={`0 0 ${size} ${string + size + 8}`}>
        <line x1={size / 2} y1="0" x2={size / 2} y2={string} stroke="#5d7a6a" strokeWidth="1.5" />
        <rect x={size / 2 - 6} y={string} width="12" height="8" rx="2" fill="#c9a24a" />
        <circle cx={size / 2} cy={string + 8 + size / 2} r={size / 2} fill={color} />
        <ellipse cx={size / 2 - size / 6} cy={string + 8 + size / 3} rx={size / 8} ry={size / 5} fill="#fff" opacity="0.35" transform={`rotate(-25 ${size / 2 - size / 6} ${string + 8 + size / 3})`} />
        <path d={`M2 ${string + 8 + size / 2} Q ${size / 2} ${string + 8 + size / 2 + 8} ${size - 2} ${string + 8 + size / 2}`} stroke="#fff" strokeOpacity="0.4" strokeWidth="2" fill="none" />
      </svg>
    </div>
  );
}

/** A wrapped present. */
export function Gift({ box = "#00a968", ribbon = "#ff5a52", size = 70, className = "" }: { box?: string; ribbon?: string; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 70 70" className={`${s.float} ${className}`}>
      <rect x="6" y="28" width="58" height="38" rx="4" fill={box} />
      <rect x="3" y="20" width="64" height="12" rx="3" fill={box} style={{ filter: "brightness(1.15)" }} />
      <rect x="31" y="20" width="8" height="46" fill={ribbon} />
      <path d="M35 20 C 22 4, 10 10, 20 20 Z M35 20 C 48 4, 60 10, 50 20 Z" fill={ribbon} />
      <circle cx="35" cy="20" r="4" fill="#c0392b" />
    </svg>
  );
}

/** A firework burst; rays scale out and fade on a loop. */
export function Firework({ color = "#b7f34a", size = 120, delay = 0, className = "", style }: { color?: string; size?: number; delay?: number; className?: string; style?: CSSProperties }) {
  const rays = 14;
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="-60 -60 120 120" className={className} style={style}>
      <g className={s.burst} style={{ animationDelay: `${delay}s` }}>
        {Array.from({ length: rays }, (_, i) => {
          const a = (i / rays) * Math.PI * 2;
          return (
            <g key={i}>
              <line x1={Math.cos(a) * 14} y1={Math.sin(a) * 14} x2={Math.cos(a) * 46} y2={Math.sin(a) * 46} stroke={color} strokeWidth="3" strokeLinecap="round" />
              <circle cx={Math.cos(a) * 54} cy={Math.sin(a) * 54} r="3" fill={color} />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

const CONFETTI_COLORS = ["#b7f34a", "#20d68a", "#ffd23f", "#eef6f1", "#ff9ad5"];

export function Confetti({ count = 40, height = 420, className = "" }: { count?: number; height?: number; className?: string }) {
  const r = seeded(count * 3, 11);
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={s.confetti}
          style={{
            left: `${r[i * 3] * 100}%`,
            width: 5 + r[i * 3 + 1] * 5,
            height: 10 + r[i * 3 + 2] * 10,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            opacity: 0.55,
            animationDuration: `${6 + r[i * 3 + 1] * 7}s`,
            animationDelay: `${-r[i * 3 + 2] * 10}s`,
            ["--fall" as string]: `${height}px`,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}

function Countdown({ endsAt, accent }: { endsAt: number; accent: string }) {
  const units = useCountdown(endsAt);
  return (
    <div className="flex items-end gap-2" aria-label="Time left in the sale">
      {(units ?? [{ k: "days", v: "–" }, { k: "hrs", v: "––" }, { k: "min", v: "––" }]).map((u) => (
        <div key={u.k} className="flex min-w-[58px] flex-col items-center rounded-xl border border-line bg-surface-2 px-2.5 py-2">
          <span className="text-2xl font-extrabold tabular-nums leading-none" style={{ color: accent }}>{u.v}</span>
          <span className="mt-1 text-[11px] uppercase tracking-[0.08em] text-fg-muted">{u.k}</span>
        </div>
      ))}
    </div>
  );
}

// ── Homepage banner (above the hero) ────────────────────────────────────────

export function HolidayHeroBanner() {
  const season = useHolidaySeason();
  if (!season) return null;
  const xmas = season === "xmas";
  const accent = xmas ? "#ff5a52" : "#c8ff55";

  return (
    <section
      aria-label={xmas ? "Christmas Sale" : "New Year Sale"}
      className={`relative overflow-hidden border-b border-line font-sans text-fg ${xmas ? s.xmasGround : s.nyGround}`}
    >
      {xmas ? <Snowfall height={460} /> : <Confetti height={460} />}
      {xmas && <StringLights className="absolute inset-x-0 top-0 h-[44px] w-full" />}

      {/* Decor on the right; hidden behind the copy on phones. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 hidden w-[46%] md:block">
        {xmas ? (
          <>
            <Ornament color="#ff5a52" size={52} string={70} className="absolute left-[14%] top-0" />
            <Ornament color="#ffd23f" size={40} string={110} delay={0.8} className="absolute left-[38%] top-0" />
            <Ornament color="#20d68a" size={46} string={54} delay={1.5} className="absolute left-[62%] top-0" />
            <Ornament color="#4ea8ff" size={36} string={95} delay={2.1} className="absolute left-[84%] top-0" />
            <div className="absolute bottom-6 left-[22%] flex items-end gap-3">
              <Gift size={92} />
              <Gift size={70} box="#c0392b" ribbon="#ffd23f" />
              <Gift size={56} box="#ffd23f" ribbon="#00a968" />
            </div>
          </>
        ) : (
          <>
            <Firework color="#c8ff55" size={170} className="absolute left-[8%] top-[6%]" />
            <Firework color="#ffd23f" size={130} delay={0.9} className="absolute left-[52%] top-[2%]" />
            <Firework color="#20d68a" size={110} delay={1.7} className="absolute left-[70%] top-[46%]" />
            <Firework color="#ff9ad5" size={90} delay={2.3} className="absolute left-[30%] top-[52%]" />
            <span className={`${s.float} absolute bottom-6 left-[18%] select-none text-[140px] font-black leading-none tracking-[-0.06em] text-transparent`} style={{ WebkitTextStroke: "2px rgba(200,255,85,0.45)" }}>
              202<span className="text-[#c8ff55]" style={{ WebkitTextStroke: "0" }}>7</span>
            </span>
          </>
        )}
      </div>

      <div className="relative mx-auto flex w-full max-w-[80rem] flex-col gap-5 px-4 pb-12 pt-14 md:px-10 md:pb-14 md:pt-16">
        <span
          className="inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold uppercase tracking-[0.12em] md:text-sm"
          style={{ color: accent, borderColor: `${accent}66`, background: `${accent}14` }}
        >
          {xmas ? "🎄 Christmas Sale" : "🎆 New Year Sale"}
        </span>
        <h2 className="m-0 max-w-[620px] text-[40px] font-extrabold leading-[1.04] tracking-[-0.035em] md:text-[60px]">
          {xmas ? (
            <>
              <span className="bg-gradient-to-r from-[#20d68a] to-[#c8ff55] bg-clip-text text-transparent">2× Clip Minutes</span>
              <br />our gift to you
            </>
          ) : (
            <>
              <span className="bg-gradient-to-r from-[#20d68a] to-[#c8ff55] bg-clip-text text-transparent">{NEW_YEAR.totalPct}% off</span>
              <br />a full year of Clipiro
            </>
          )}
        </h2>
        <p className="m-0 max-w-[560px] text-base text-fg-muted md:text-lg">
          {xmas
            ? "Double minutes on every Clip Minutes pack, and month one doubled on any new plan. Minutes never expire. No code needed."
            : `Extra ${NEW_YEAR.extraPct}% off every yearly plan, on top of the ${NEW_YEAR.yearlyPct}% yearly saving. Pay with UPI, applied automatically.`}
        </p>
        <div className="flex flex-wrap items-center gap-5">
          <Link
            href={xmas ? "/pricing#plans" : "/pricing?billing=yearly#plans"}
            className="inline-flex h-12 items-center rounded-xl bg-primary px-6 text-base font-bold text-on-primary no-underline transition-colors hover:bg-primary-hover"
          >
            {xmas ? "Unwrap 2× minutes" : "See yearly plans"}
          </Link>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
              Ends {xmas ? CHRISTMAS.endLabel : NEW_YEAR.endLabel}, 11:59 PM IST
            </span>
            <Countdown endsAt={xmas ? CHRISTMAS.endsAt : NEW_YEAR.endsAt} accent={accent} />
          </div>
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
  const accent = xmas ? "#ff5a52" : "#c8ff55";

  return (
    <section
      aria-label={xmas ? "Christmas Sale" : "New Year Sale"}
      className={`relative mx-auto flex max-w-[1120px] overflow-hidden rounded-[20px] border border-line font-sans text-fg ${xmas ? s.xmasCard : s.nyCard}`}
    >
      {xmas ? <Snowfall count={28} height={240} /> : <Confetti count={24} height={240} />}
      {xmas && <StringLights bulbs={16} className="absolute inset-x-0 top-0 h-[34px] w-full" />}

      <div className="relative z-[1] flex flex-1 flex-col gap-3 p-6 pt-9 sm:p-7 sm:pt-10 md:pr-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded-full px-2.5 py-1 text-xs font-extrabold uppercase tracking-[0.06em] text-[#0b0f0c]" style={{ background: accent }}>
            {xmas ? "Christmas Sale" : "New Year Sale"}
          </span>
          <span className="text-[13px] text-fg-muted">Ends {xmas ? CHRISTMAS.endLabel : NEW_YEAR.endLabel}, 11:59 PM IST</span>
        </div>
        <h2 className="m-0 text-2xl font-extrabold leading-tight tracking-[-0.025em] sm:text-[30px]">
          {xmas ? (
            <>Merry Christmas! <span className="text-primary">2× Clip Minutes</span> on every pack</>
          ) : (
            <>Happy New Year! <span className="text-primary">{NEW_YEAR.totalPct}% off</span> a full year</>
          )}
        </h2>
        <p className="m-0 text-[15px] text-fg-muted">
          {xmas
            ? "Packs come with double the minutes, and a new plan's first month is doubled too. Applied automatically."
            : `Extra ${NEW_YEAR.extraPct}% off any yearly plan's first payment with UPI. Pro works out to ₹1,319/mo.`}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => openBilling({ view: "plans" })}
            className="inline-flex h-11 items-center rounded-[10px] bg-primary px-5 text-[15px] font-bold text-on-primary transition-colors hover:bg-primary-hover"
          >
            {xmas ? "Unwrap 2× minutes" : "See yearly plans"}
          </button>
          <Countdown endsAt={xmas ? CHRISTMAS.endsAt : NEW_YEAR.endsAt} accent={accent} />
        </div>
      </div>

      <div aria-hidden="true" className="relative hidden w-[360px] flex-none md:block lg:w-[420px]">
        {xmas ? (
          <>
            <Ornament color="#ff5a52" size={44} string={60} className="absolute left-[60px] top-0" />
            <Ornament color="#ffd23f" size={34} string={92} delay={1} className="absolute left-[170px] top-0" />
            <Ornament color="#4ea8ff" size={38} string={48} delay={1.8} className="absolute left-[290px] top-0" />
            <div className="absolute bottom-4 left-[90px] flex items-end gap-2">
              <Gift size={76} />
              <Gift size={58} box="#c0392b" ribbon="#ffd23f" />
            </div>
          </>
        ) : (
          <>
            <Firework color="#c8ff55" size={140} className="absolute left-[30px] top-[10px]" />
            <Firework color="#ffd23f" size={100} delay={1.1} className="absolute left-[220px] top-[60px]" />
            <span className={`${s.float} absolute bottom-3 left-[110px] text-[84px] font-black leading-none tracking-[-0.06em] text-transparent`} style={{ WebkitTextStroke: "2px rgba(200,255,85,0.5)" }}>
              202<span className="text-[#c8ff55]" style={{ WebkitTextStroke: "0" }}>7</span>
            </span>
          </>
        )}
      </div>
    </section>
  );
}
