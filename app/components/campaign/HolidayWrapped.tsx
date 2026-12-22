"use client";
/* eslint-disable @next/next/no-img-element -- signed clip thumbnail at a fixed size */

// Dashboard Home, under the sale card, during the Christmas / New Year sales:
//   "2026, wrapped"   the user's own year on Clipiro, real counts from
//                     /api/holiday/wrapped, counting up in a popup, shareable
//                     as a story picture (HolidayStory)
//   "In 60 seconds"   a recap video of the year's best clips (HolidayRecap)
//   Gift calendar     HolidayCalendar
//   Badge             HolidayBadge
//   "Your 2027 goals" a three-item checklist (New Year only), kept in this
//                     browser; ticking one pops confetti

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { celebrateHoliday } from "./HolidayEffects";
import { useHolidaySeason, type HolidaySeason } from "./HolidayDecor";
import { HolidayBadgeCard } from "./HolidayBadge";
import { HolidayCalendarCard } from "./HolidayCalendar";
import { HolidayRecap } from "./HolidayRecap";
import { HolidayStory } from "./HolidayStory";
import { useOptionalAuthUser } from "@/app/components/AuthContext";
import s from "./holiday.module.css";

interface Wrapped {
  year: number;
  videos: number;
  clips: number;
  shortMinutes: number;
  best: { title: string | null; score: number | null; thumbnailUrl: string | null } | null;
}

function useCountUp(target: number, run: boolean): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!run) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = reduced ? 1 : Math.min(1, (now - start) / 1100);
      setT(1 - Math.pow(1 - p, 3));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [run]);
  return Math.round(target * t);
}

function Stat({ value, suffix = "", label, sub, delay, run }: { value: number; suffix?: string; label: string; sub: string; delay: number; run: boolean }) {
  const v = useCountUp(value, run);
  return (
    <div className={`rounded-2xl bg-white/[0.06] px-4 py-4 ring-1 ring-white/10 ${s.rise}`} style={{ animationDelay: `${delay}s` }}>
      <b className="block text-[34px] leading-none text-[#c8ff55] tabular-nums">{v.toLocaleString("en-IN")}{suffix}</b>
      <b className="mt-1.5 block text-[15px]">{label}</b>
      <span className="text-[13px] text-[#9aa49f]">{sub}</span>
    </div>
  );
}

function WrappedModal({ season, onClose }: { season: HolidaySeason; onClose: () => void }) {
  const user = useOptionalAuthUser();
  const [data, setData] = useState<Wrapped | null>(null);
  const [failed, setFailed] = useState(false);
  const [story, setStory] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/holiday/wrapped", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Wrapped) => { if (live) setData(d); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (story) return; // the story has its own Escape handling
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, story]);

  const empty = data && data.clips === 0;
  if (story && data) return <HolidayStory season={season} data={data} name={user?.name?.trim() || "My channel"} onClose={onClose} />;

  return (
    <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your 2026 on Clipiro"
        onClick={(e) => e.stopPropagation()}
        className={`relative flex max-h-[92vh] w-full max-w-[940px] flex-col gap-7 overflow-y-auto rounded-[26px] p-6 font-sans text-white ring-1 ring-white/15 sm:p-9 md:flex-row ${s.wrapped} ${s.pop}`}
      >
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-xl hover:bg-white/20">×</button>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <span className="text-[13px] font-extrabold tracking-[0.16em] text-[#c8ff55]">YOUR YEAR ON CLIPIRO</span>
          <h2 className="m-0 text-[44px] font-black leading-none tracking-[-0.04em] sm:text-[54px]">2026, wrapped</h2>
          {failed ? (
            <p className="m-0 text-[#cfd8d3]">Couldn&apos;t load your year just now. Try again in a minute.</p>
          ) : !data ? (
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((i) => <div key={i} className="h-[104px] animate-pulse rounded-2xl bg-white/[0.06]" />)}
            </div>
          ) : empty ? (
            <p className="m-0 text-[17px] leading-relaxed text-[#cfd8d3]">
              No clips yet this year, which makes 2027 your year one. Drop in a long video and AutoClip will find the moments worth posting.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Stat value={data.clips} label="clips made" sub="ready to post" delay={0} run />
              <Stat value={data.videos} label={data.videos === 1 ? "video clipped" : "videos clipped"} sub="with AutoClip" delay={0.12} run />
              <Stat value={data.shortMinutes} label="minutes of shorts" sub="cut, framed and captioned" delay={0.24} run />
              <Stat value={data.best?.score ?? 0} suffix="/100" label="best clip score" sub={data.best?.title ? `“${data.best.title}”` : "your top moment"} delay={0.36} run />
            </div>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            {data && !empty && (
              <button type="button" onClick={() => setStory(true)} className="h-12 rounded-xl bg-[#c8ff55] px-5 font-extrabold text-[#071006]">Share my year</button>
            )}
            <button type="button" onClick={onClose} className="h-12 rounded-xl px-5 font-bold ring-1 ring-white/25 hover:bg-white/5">Close</button>
          </div>
        </div>
        {data?.best?.thumbnailUrl && (
          <div className="flex w-full flex-none flex-col gap-2.5 rounded-[22px] bg-gradient-to-b from-[#0f3a2a] to-[#071006] p-4 ring-2 ring-white/15 md:w-[250px]">
            <img src="/logo-emerald.png" alt="Clipiro" className="h-5 w-auto self-start" />
            <b className="text-[26px] leading-[1.05]">My best clip of 2026</b>
            <img src={data.best.thumbnailUrl} alt="" className="mx-auto aspect-[9/16] w-[150px] rounded-2xl object-cover" />
            <span className="text-[13px] font-extrabold text-[#c8ff55]">Scored {data.best.score}/100 · clipiro.com</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── 2027 goals (New Year only) ──────────────────────────────────────────────

const GOALS = ["Post 3 shorts a week", "Clip every long video I make", "Try Clipiro Autopilot"];
const GOALS_KEY = "clipiro:goals-2027";

function subscribeGoals(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener("clipiro:goals", cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener("clipiro:goals", cb); };
}
function readGoals(): string {
  try { return window.localStorage.getItem(GOALS_KEY) ?? "000"; } catch { return "000"; }
}

function GoalsCard() {
  const raw = useSyncExternalStore(subscribeGoals, readGoals, () => "000");
  const done = GOALS.map((_, i) => raw[i] === "1");
  const toggle = (i: number) => {
    const next = done.map((d, j) => (j === i ? !d : d));
    try { window.localStorage.setItem(GOALS_KEY, next.map((d) => (d ? "1" : "0")).join("")); } catch { /* private mode */ }
    window.dispatchEvent(new Event("clipiro:goals"));
    if (next[i]) celebrateHoliday(next.every(Boolean) ? "All three goals set. Here's to 2027!" : "Goal set for 2027");
  };
  return (
    <section aria-label="Your 2027 goals" className="flex flex-1 flex-col gap-2 rounded-[20px] bg-[#c8ff55] p-5 font-sans text-[#071006]">
      <span className="text-xs font-extrabold tracking-[0.14em]">YOUR 2027 GOALS · {done.filter(Boolean).length} / 3</span>
      {GOALS.map((g, i) => (
        <label key={g} className="flex cursor-pointer items-center gap-3 rounded-xl bg-[#071006]/[0.07] px-3 py-2.5 text-[16px] font-bold">
          <input type="checkbox" checked={done[i]} onChange={() => toggle(i)} className="h-5 w-5 flex-none accent-[#071006]" />
          <span className={done[i] ? "line-through decoration-2 opacity-70" : ""}>{g}</span>
        </label>
      ))}
    </section>
  );
}

export function HolidayYearCards() {
  const season = useHolidaySeason();
  const [open, setOpen] = useState<"wrapped" | "recap" | null>(null);
  const close = useCallback(() => setOpen(null), []);
  if (!season) return null;
  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4">
    <div className="flex flex-col gap-4 md:flex-row">
      <section aria-label="2026, wrapped" className={`flex flex-1 flex-col gap-2 rounded-[20px] p-5 font-sans text-white ring-1 ring-white/10 ${s.wrapped}`}>
        <span className="text-xs font-extrabold tracking-[0.14em] text-[#c8ff55]">YOUR YEAR ON CLIPIRO</span>
        <b className="text-[26px] leading-tight tracking-[-0.03em]">2026, wrapped</b>
        <span className="text-sm text-[#9aa49f]">Your clips, videos and best moment of the year.</span>
        <div className="mt-auto flex flex-wrap gap-2.5 pt-1">
          <button type="button" onClick={() => setOpen("wrapped")} className="h-11 rounded-xl bg-[#c8ff55] px-5 font-extrabold text-[#071006]">See your 2026</button>
          <button type="button" onClick={() => setOpen("recap")} className="h-11 rounded-xl px-4 font-bold ring-1 ring-white/25 hover:bg-white/5">Your year in 60 seconds</button>
        </div>
      </section>
      <HolidayCalendarCard season={season} />
    </div>
    <div className="flex flex-col gap-4 empty:hidden md:flex-row">
      <HolidayBadgeCard season={season} />
      {season === "ny" && <GoalsCard />}
    </div>
      {open === "wrapped" && <WrappedModal season={season} onClose={close} />}
      {open === "recap" && <HolidayRecap season={season} onClose={close} />}
    </div>
  );
}
