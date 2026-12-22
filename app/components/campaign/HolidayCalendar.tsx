"use client";

// The gift calendar (approved mockup, 22 Dec 2026): 14 doors, one a day from
// 23 December to 5 January. What is behind each door, and the minutes, live in
// lib/holiday-calendar.ts; the server opens doors (/api/holiday/calendar).

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/app/components/AuthContext";
import { CALENDAR_OPENS_AT, DOORS, isDoorUnlocked, todaysDoor, type GiftKind } from "@/lib/holiday-calendar";
import type { HolidaySeason } from "./HolidayDecor";
import { HolidayDialog, ctaClass } from "./HolidayDialog";
import { playJingle } from "./holidaySound";
import s from "./holiday.module.css";

const ICON: Record<GiftKind | "box", string> = {
  captions: "M3 5h18v14H3ZM7 12h4M13 12h4M7 15.5h6",
  tip: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.1A6 6 0 0 0 12 3Z",
  minutes: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM12 7v5l3.5 2",
  stickers: "M4 4h16v10l-6 6H4ZM14 20v-6h6M8.5 9h.01M14 9h.01M8.5 12.5q3 2.5 5.5 0",
  box: "M4 11h16v9H4ZM3 7h18v4H3ZM12 7v13M12 7C8 1 4 5 7 7M12 7c4-6 8-2 5 0",
};
const GO: Record<Exclude<GiftKind, "minutes">, { label: string; href: string }> = {
  captions: { label: "Try it in Caption Studio", href: "/dashboard/captions" },
  tip: { label: "Try it on a clip", href: "/dashboard/create/auto-clip" },
  stickers: { label: "Open the editor", href: "/dashboard/editor" },
};
const XMAS_FACE = ["bg-[#c91f16]", "bg-[#0f7a4d]", "bg-[#8a0d0d]", "bg-[#14506a]"];
const NY_FACE = ["bg-[#c8ff55]", "bg-[#ff4dc4]", "bg-[#4ea8ff]", "bg-[#ff7a45]"];
const BIT = ["bg-[#c8ff55]", "bg-[#ff4dc4]", "bg-[#4ea8ff]", "bg-[#ff7a45]", "bg-white/95"];

const Icon = ({ kind, className }: { kind: GiftKind | "box"; className: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}><path d={ICON[kind]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const dayOf = (date: string) => Number(date.slice(8));
const monthOf = (date: string) => (date.slice(5, 7) === "12" ? "Dec" : "Jan");

interface CalendarState { live: boolean; now: number; opened: string[] }

export function useCalendar() {
  return useQuery({
    queryKey: ["holiday-calendar"],
    staleTime: 60_000,
    queryFn: async (): Promise<CalendarState & { skew: number }> => {
      const r = await fetch("/api/holiday/calendar", { credentials: "same-origin" });
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as CalendarState;
      return { ...d, skew: d.now - Date.now() };
    },
  });
}

function useServerNow(skew: number): number {
  const [now, setNow] = useState(() => Date.now() + skew);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew), 30_000);
    return () => clearInterval(t);
  }, [skew]);
  return now;
}

/** On Home: how many doors are open, and whether today's is waiting. */
export function HolidayCalendarCard({ season }: { season: HolidaySeason }) {
  const { data } = useCalendar();
  const [open, setOpen] = useState(false);
  if (!data?.live) return null;
  const today = todaysDoor(data.now);
  const waiting = today >= 0 && !data.opened.includes(DOORS[today].date);
  const xmas = season === "xmas";
  return (
    <section aria-label="Gift calendar" className={`flex flex-1 flex-col gap-2 rounded-[20px] p-5 font-sans ${xmas ? `${s.exitRed} text-white` : "bg-[#ff4dc4] text-[#1c0414]"}`}>
      <b className="text-[26px] leading-tight tracking-[-0.03em]">14 days, 14 gifts</b>
      <span className="text-sm opacity-90">{waiting ? "Today’s door is waiting for you." : `${data.opened.length} of 14 opened. ${today === DOORS.length - 1 ? "That was the last door." : "The next one unlocks at midnight."}`}</span>
      <button type="button" onClick={() => setOpen(true)} className={`mt-auto h-11 w-fit rounded-xl px-5 font-extrabold ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-white"}`}>{waiting ? "Open today’s door" : "See the calendar"}</button>
      {open && <CalendarDialog state={data} season={season} onClose={() => setOpen(false)} />}
    </section>
  );
}

function CalendarDialog({ state, season, onClose }: { state: CalendarState & { skew: number }; season: HolidaySeason; onClose: () => void }) {
  const cache = useQueryClient();
  const { refreshUser } = useAuth();
  const now = useServerNow(state.skew);
  const today = todaysDoor(now);
  const [show, setShow] = useState<number | null>(null);
  const panel = useRef<HTMLElement>(null);
  // On phones the gift is below the doors: bring it into view once one opens.
  useEffect(() => {
    if (show === null || window.innerWidth >= 1024) return;
    const t = setTimeout(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 700);
    return () => clearTimeout(t);
  }, [show]);
  const [burst, setBurst] = useState(-1);
  const [nudge, setNudge] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const opened = useMemo(() => new Set(state.opened), [state.opened]);
  const waiting = today >= 0 && !opened.has(DOORS[today].date);
  const xmas = season === "xmas";

  const open = async (i: number) => {
    const door = DOORS[i];
    setError("");
    if (opened.has(door.date)) { setShow(i); return; }
    if (!isDoorUnlocked(i, now)) { setNudge(i); setTimeout(() => setNudge(-1), 350); return; }
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch("/api/holiday/calendar", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: door.date }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "");
      playJingle(door.season);
      cache.setQueryData<CalendarState & { skew: number }>(["holiday-calendar"], (old) => old && { ...old, opened: [...new Set([...old.opened, door.date])] });
      setShow(i);
      setBurst(i);
      setTimeout(() => setBurst(-1), 900);
      if (door.minutes) void refreshUser();
    } catch (e) {
      setError((e instanceof Error && e.message) || "That door is stuck. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const gift = show === null ? null : DOORS[show];
  const giftXmas = gift ? gift.season === "xmas" : xmas;
  return (
    <HolidayDialog label="Gift calendar" onClose={onClose} className="max-w-[1160px] bg-surface-1 text-fg ring-1 ring-line-strong">
      <div className="flex flex-col gap-6 p-5 sm:p-8 lg:flex-row lg:gap-9">
        <div className="min-w-0 flex-1">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 pr-10 lg:pr-0">
            <div>
              <h2 className="m-0 text-[30px] font-extrabold tracking-[-0.035em] sm:text-[38px]">14 days, 14 gifts</h2>
              <p className="m-0 mt-1.5 text-base text-fg-muted">A new door opens every day until 5 January.</p>
            </div>
            <p className="m-0 text-sm text-fg-muted"><b className="text-[22px] text-fg">{opened.size} of 14</b> opened</p>
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 sm:gap-3.5">
            {DOORS.map((d, i) => {
              const dx = d.season === "xmas";
              const isOpen = opened.has(d.date);
              const locked = !isDoorUnlocked(i, now);
              const face = dx ? XMAS_FACE[i % 4] : NY_FACE[i % 4];
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => void open(i)}
                  aria-label={`${dayOf(d.date)} ${monthOf(d.date)}: ${isOpen ? d.title : locked ? "not open yet" : "open this door"}`}
                  className={`relative h-[118px] rounded-[18px] text-left [perspective:900px] sm:h-[150px] ${nudge === i ? s.nudge : ""}`}
                >
                  <span aria-hidden="true" className={`absolute inset-0 flex flex-col justify-center gap-2 rounded-[18px] bg-surface-2 p-3 ring-1 ring-line sm:pl-7 ${dx ? "text-[#ffd23f]" : "text-[#c8ff55]"} ${isOpen ? "" : "invisible"}`}>
                    <Icon kind={d.kind} className="h-8 w-8 sm:h-10 sm:w-10" />
                    <b className="text-[12px] leading-tight sm:text-sm">{d.title}</b>
                  </span>
                  <span aria-hidden="true" className={`absolute inset-0 flex flex-col gap-1 rounded-[18px] p-3.5 ${s.door} ${isOpen ? s.doorOpen : ""} ${locked ? `bg-surface-3 ${dx ? "text-[#ff8a80]" : "text-fg-muted"}` : `${face} ${dx ? "text-white" : "text-[#071006]"}`} ${i === today && !isOpen ? s.ready : ""}`}>
                    <span className="text-[34px] font-black leading-none tracking-[-0.05em] sm:text-[42px]">{dayOf(d.date)}</span>
                    <span className="text-[13px] font-bold opacity-85">{monthOf(d.date)}</span>
                    <span className="absolute right-3 top-1/2 h-2 w-2 rounded-full bg-current opacity-70" />
                    {!locked && <span className="absolute bottom-3 left-3 rounded-full bg-[#071006]/80 px-2.5 py-1 text-[12px] font-extrabold text-white">{i < today ? "Still open" : "Open me"}</span>}
                  </span>
                  {burst === i && (
                    <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-[2]">
                      {Array.from({ length: 16 }, (_, k) => {
                        const a = (k / 16) * Math.PI * 2, q = 70 + ((k * 37) % 70);
                        return <span key={k} className={`${s.bit} h-3 w-2 rounded-[2px] ${BIT[k % 5]}`} style={{ ["--dx" as string]: `${Math.cos(a) * q}px`, ["--dy" as string]: `${Math.sin(a) * q}px`, ["--rot" as string]: `${k * 40}deg` } as CSSProperties} />;
                      })}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <aside ref={panel} aria-live="polite" className="flex flex-col rounded-[22px] bg-white/5 p-5 ring-1 ring-line lg:w-[310px]">
          <span className="text-sm font-semibold text-fg-muted">Today is {new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(Math.max(now, CALENDAR_OPENS_AT))}</span>
          <div key={show ?? "none"} className={`flex flex-1 flex-col ${s.rise}`}>
            <div className={`my-4 grid h-[130px] place-items-center rounded-[20px] lg:h-[200px] ${giftXmas ? `${s.exitRed} text-[#ffd23f]` : "bg-[#c8ff55] text-[#071006]"}`}>
              <Icon kind={gift?.kind ?? "box"} className="h-20 w-20 lg:h-24 lg:w-24" />
            </div>
            <h3 className="m-0 text-[26px] font-extrabold leading-[1.1] tracking-[-0.03em]">{gift?.title ?? (waiting ? "Today’s door is waiting" : "Come back tomorrow")}</h3>
            <p className="m-0 mb-5 mt-2.5 text-base leading-normal text-fg-muted">{gift?.text ?? (waiting ? "Open it to see what’s inside." : today === DOORS.length - 1 ? "That was the last door. Happy New Year." : "You’ve opened today’s gift. The next door unlocks at midnight.")}</p>
            {error && <p role="alert" className="m-0 mb-3 text-sm text-error">{error}</p>}
            {gift ? (
              gift.kind === "minutes"
                ? <Link href="/dashboard/create/auto-clip" onClick={onClose} className={`${ctaClass(giftXmas)} mt-auto`}>Use them on a clip</Link>
                : <Link href={GO[gift.kind].href} onClick={onClose} className={`${ctaClass(giftXmas)} mt-auto`}>{GO[gift.kind].label}</Link>
            ) : waiting && <button type="button" disabled={busy} onClick={() => void open(today)} className={`${ctaClass(xmas)} mt-auto`}>Open today’s door</button>}
          </div>
        </aside>
      </div>
    </HolidayDialog>
  );
}
