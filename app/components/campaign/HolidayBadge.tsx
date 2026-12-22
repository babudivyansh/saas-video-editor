"use client";

// The holiday badge: a medal for making a clip during the sale. Shown on Home
// (locked or earned), in Settings → Profile for good, and as a one-time unlock
// popup when a run's clips finish. The server decides who has it
// (/api/holiday/badges).

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { HOLIDAY_BADGES, type HolidayBadge } from "@/lib/holiday-badges";
import { Confetti, Snowfall, type HolidaySeason } from "./HolidayDecor";
import { HolidayDialog } from "./HolidayDialog";
import { playJingle } from "./holidaySound";
import s from "./holiday.module.css";

const EDGE = (() => {
  let d = "";
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r = i % 2 ? 86 : 96;
    d += `${i ? "L" : "M"}${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`;
  }
  return `${d}Z`;
})();

function useBadges(enabled = true) {
  return useQuery({
    queryKey: ["holiday-badges"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<string[]> => {
      const r = await fetch("/api/holiday/badges", { credentials: "same-origin" });
      if (!r.ok) throw new Error(String(r.status));
      return ((await r.json()) as { earned: string[] }).earned;
    },
  });
}

export function Medal({ season, size, earned = true }: { season: HolidaySeason; size: number; earned?: boolean }) {
  const id = useId().replace(/:/g, "");
  const gold = earned ? `url(#mg${id})` : "#33413b";
  const face = earned ? (season === "xmas" ? "#a5130d" : "#10240a") : "#1b2622";
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true" className="flex-none">
      <defs>
        <linearGradient id={`mg${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff6cf" /><stop offset=".35" stopColor="#ffd23f" /><stop offset=".7" stopColor="#d99a00" /><stop offset="1" stopColor="#ffe58a" /></linearGradient>
        <clipPath id={`mc${id}`}><circle cx="100" cy="100" r="72" /></clipPath>
      </defs>
      <path d={EDGE} fill={gold} />
      <circle cx="100" cy="100" r="74" fill={face} />
      <circle cx="100" cy="100" r="67" fill="none" stroke={earned ? "#ffd23f" : "#33413b"} strokeWidth="1.5" strokeDasharray="1 5" strokeLinecap="round" />
      <g clipPath={`url(#mc${id})`}>
        <path d="M84 46L126 70L84 94Z" fill={gold} />
        <text x="100" y="132" textAnchor="middle" fontSize="40" fontWeight="900" fill={gold} letterSpacing="-2">{season === "xmas" ? "2026" : "2027"}</text>
        <text x="100" y="150" textAnchor="middle" fontSize="13" fontWeight="700" fill={earned ? "#fff" : "#5f6b66"}>{season === "xmas" ? "Holiday Clipper" : "First clip"}</text>
        {earned && <rect x="60" y="0" width="26" height="200" fill="#fff" opacity=".28" className={s.glint} />}
      </g>
    </svg>
  );
}

/** On Home during the sale: the badge you can still earn, or the one you have. */
export function HolidayBadgeCard({ season }: { season: HolidaySeason }) {
  const { data } = useBadges();
  const badge = HOLIDAY_BADGES.find((b) => b.season === season)!;
  if (!data) return null;
  const earned = data.includes(badge.id);
  return (
    <section aria-label={badge.name} className="flex flex-1 items-center gap-4 rounded-[20px] bg-surface-1 p-5 font-sans text-fg ring-1 ring-line-strong">
      <Medal season={season} size={92} earned={earned} />
      <div className="flex min-w-0 flex-col gap-1">
        <b className="text-[20px] leading-tight tracking-[-0.02em]">{badge.name}</b>
        <span className="text-sm text-fg-muted">{earned ? "It’s on your profile now." : `${badge.how}. It stays on your profile.`}</span>
        {!earned && <Link href="/dashboard/create/auto-clip" className="mt-1 text-sm font-bold text-primary hover:underline">Make a clip</Link>}
      </div>
    </section>
  );
}

/** Settings → Profile. Nothing at all for people without one. */
export function ProfileBadges() {
  const { data } = useBadges();
  const mine = HOLIDAY_BADGES.filter((b) => data?.includes(b.id));
  if (!mine.length) return null;
  return (
    <div className="mt-4 flex flex-wrap gap-4" aria-label="Your badges">
      {mine.map((b) => (
        <span key={b.id} className="inline-flex items-center gap-2.5 text-sm font-semibold text-ink"><Medal season={b.season} size={44} />{b.name}</span>
      ))}
    </div>
  );
}

const SEEN = (b: HolidayBadge) => `clipiro:badge-seen:${b.id}`;

/** Listens for finished clips (celebrateHoliday) and shows a new badge once. */
export function BadgeUnlock() {
  const [badge, setBadge] = useState<HolidayBadge | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      // Let the "clips ready" shower finish first.
      timer = setTimeout(async () => {
        const fresh = HOLIDAY_BADGES.filter((b) => {
          try { return Date.now() >= b.startsAt && Date.now() <= b.endsAt && window.localStorage.getItem(SEEN(b)) !== "1"; } catch { return false; }
        });
        if (!fresh.length) return;
        const r = await fetch("/api/holiday/badges", { credentials: "same-origin" }).catch(() => null);
        if (!r?.ok) return;
        const { earned } = (await r.json()) as { earned: string[] };
        const won = fresh.find((b) => earned.includes(b.id));
        if (!won || document.querySelector('[aria-modal="true"]')) return;
        try { window.localStorage.setItem(SEEN(won), "1"); } catch { /* checked above */ }
        playJingle(won.season);
        setBadge(won);
      }, 3200);
    };
    window.addEventListener("clipiro:holiday-celebrate", check);
    return () => { clearTimeout(timer); window.removeEventListener("clipiro:holiday-celebrate", check); };
  }, []);
  if (!badge) return null;
  const xmas = badge.season === "xmas";
  return (
    <HolidayDialog label={`Badge unlocked: ${badge.name}`} onClose={() => setBadge(null)} className={`max-w-[480px] ${xmas ? `${s.pine} text-white` : "bg-[#c8ff55] text-[#071006]"}`}>
      <div className="relative flex flex-col items-center overflow-hidden px-6 pb-8 pt-10 text-center">
        {xmas ? <Snowfall count={26} fall={620} /> : <Confetti count={26} fall={620} />}
        <span className={`relative ${s.medal}`}><Medal season={badge.season} size={260} /></span>
        <h2 className="relative m-0 mt-4 text-[34px] font-extrabold tracking-[-0.035em]">{badge.name}</h2>
        <p className="relative m-0 mb-6 mt-1.5 text-base opacity-90">Badge unlocked. It’s on your profile.</p>
        <button type="button" onClick={() => setBadge(null)} className={`relative h-12 rounded-xl px-7 font-extrabold ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}>Nice</button>
      </div>
    </HolidayDialog>
  );
}
