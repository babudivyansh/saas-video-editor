"use client";
/* eslint-disable @next/next/no-img-element -- signed clip thumbnails at small sizes */

// "Your year in 60 seconds": pick up to six of the year's best clips, watch
// them back to back, then open the result as a normal project in the editor to
// change or export. The preview plays the clips themselves, a few seconds of
// each; the project (POST /api/holiday/recap) has ten seconds of each with the
// month and title written over it.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Confetti, Snowfall, type HolidaySeason } from "./HolidayDecor";
import { HolidayDialog, ctaClass, quietClass } from "./HolidayDialog";
import { useReducedMotion } from "./HolidayEffects";
import s from "./holiday.module.css";

interface YearClip { id: string; title: string | null; score: number | null; month: string; createdAt: string; durationSec: number; thumbnailUrl: string | null; videoUrl: string | null }

const PREVIEW_MS = 3500;

function Player({ clips, season, onRestart }: { clips: YearClip[]; season: HolidaySeason; onRestart: () => void }) {
  const [at, setAt] = useState(0);
  const [muted, setMuted] = useState(true);
  const reduced = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const xmas = season === "xmas";
  const over = at >= clips.length;
  const clip = clips[Math.min(at, clips.length - 1)];

  useEffect(() => {
    if (over) return;
    const t = setTimeout(() => setAt((i) => i + 1), PREVIEW_MS);
    return () => clearTimeout(t);
  }, [at, over]);
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted, at]);

  return (
    <div className="relative mx-auto aspect-[9/16] w-[min(72vw,280px)] flex-none overflow-hidden rounded-[26px] bg-surface-3 shadow-[0_24px_60px_rgba(0,0,0,0.6)] md:w-[min(340px,44vh)]">
      {clip.videoUrl ? (
        <video key={`${clip.id}-${over}`} ref={video} src={clip.videoUrl} poster={clip.thumbnailUrl ?? undefined} autoPlay={!over} muted playsInline preload="auto" className={`absolute inset-0 h-full w-full object-cover ${over ? "scale-110 blur-lg brightness-50" : ""}`} />
      ) : clip.thumbnailUrl && <img src={clip.thumbnailUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent via-45% to-black/80" />
      {!reduced && !over && <span key={`f${at}`} aria-hidden="true" className={`absolute inset-0 bg-white/95 ${s.cutFlash}`} />}
      {xmas ? <Snowfall count={22} fall={620} /> : <Confetti count={18} fall={620} />}
      <div aria-hidden="true" className="absolute inset-x-3.5 top-3.5 flex gap-1">
        {Array.from({ length: clips.length + 1 }, (_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= at ? "bg-white/95" : "bg-white/35"}`} />)}
      </div>
      <div key={at} className={`absolute inset-x-6 bottom-10 text-white ${s.rise}`}>
        <span className={`inline-block rounded-full px-3 py-1.5 text-sm font-extrabold ${xmas ? "bg-[#e0261b] text-white" : "bg-[#c8ff55] text-[#071006]"}`}>{over ? "2026" : clip.month}</span>
        <p className="m-0 mt-3 line-clamp-4 text-[26px] font-extrabold leading-[1.05] tracking-[-0.035em] sm:text-[32px]">{over ? (xmas ? "Merry Christmas from my channel" : "See you in 2027") : clip.title || "A good one"}</p>
      </div>
      {over ? (
        <button type="button" onClick={onRestart} className="absolute inset-0 text-transparent">Play again</button>
      ) : (
        <button type="button" onClick={() => setMuted(!muted)} className="absolute right-3 top-7 min-h-10 rounded-full bg-black/45 px-3.5 text-[13px] font-bold text-white">{muted ? "Sound on" : "Mute"}</button>
      )}
    </div>
  );
}

export function HolidayRecap({ season, onClose }: { season: HolidaySeason; onClose: () => void }) {
  const router = useRouter();
  const [clips, setClips] = useState<YearClip[] | null>(null);
  const [max, setMax] = useState(6);
  const [picked, setPicked] = useState<string[]>([]);
  const [mode, setMode] = useState<"pick" | "play">("pick");
  const [run, setRun] = useState(0);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const xmas = season === "xmas";

  useEffect(() => {
    let live = true;
    fetch("/api/holiday/recap", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { clips: YearClip[]; max: number }) => {
        if (!live) return;
        setClips(d.clips);
        setMax(d.max);
        setPicked(d.clips.slice(0, d.max).map((c) => c.id));
      })
      .catch(() => { if (live) setError("Couldn’t load your clips just now. Try again in a minute."); });
    return () => { live = false; };
  }, []);

  const chosen = (clips ?? []).filter((c) => picked.includes(c.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const seconds = Math.round(chosen.reduce((t, c) => t + Math.min(10, c.durationSec), 0));
  const toggle = (id: string) => {
    setError("");
    if (picked.includes(id)) setPicked(picked.filter((p) => p !== id));
    else if (picked.length >= max) setError(`Up to ${max} clips. Take one out first.`);
    else setPicked([...picked, id]);
  };
  const openEditor = async () => {
    setOpening(true);
    setError("");
    try {
      const r = await fetch("/api/holiday/recap", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clipIds: chosen.map((c) => c.id), season }) });
      const d = (await r.json().catch(() => ({}))) as { projectId?: string; error?: string };
      if (!r.ok || !d.projectId) throw new Error(d.error ?? "Couldn’t make the project. Try again.");
      router.push(`/dashboard/editor?projectId=${encodeURIComponent(d.projectId)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t make the project. Try again.");
      setOpening(false);
    }
  };

  return (
    <HolidayDialog label="Your year in 60 seconds" onClose={onClose} className="max-w-[1040px] bg-surface-1 text-fg ring-1 ring-line-strong">
      {mode === "pick" ? (
        <div className="p-5 sm:p-8">
          <h2 className="m-0 pr-12 text-[30px] font-extrabold tracking-[-0.035em] sm:text-[38px]">Your best moments of 2026</h2>
          <p className="m-0 mb-5 mt-2 text-base text-fg-muted">
            {clips?.length === 0 ? "No finished clips from 2026 yet. Make one with AutoClip and come back." : "We picked your highest scoring clips. Swap any of them out."}
          </p>
          {!clips && !error && <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-[9/12] animate-pulse rounded-2xl bg-white/5" />)}</div>}
          {clips && clips.length > 0 && (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {clips.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button key={c.id} type="button" aria-pressed={on} aria-label={`${c.title || "Clip"}, ${c.month}`} onClick={() => toggle(c.id)} className={`relative aspect-[9/12] overflow-hidden rounded-2xl bg-surface-3 transition-opacity ${on ? `opacity-100 ring-[3px] ring-inset ${xmas ? "ring-[#ffd23f]" : "ring-[#c8ff55]"}` : "opacity-45"}`}>
                    {c.thumbnailUrl && <img src={c.thumbnailUrl} alt="" loading="lazy" className={`h-full w-full object-cover ${on ? "p-[3px]" : ""}`} />}
                    <span aria-hidden="true" className={`absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full text-[15px] font-black ${on ? (xmas ? "bg-[#ffd23f] text-[#071006]" : "bg-[#c8ff55] text-[#071006]") : "bg-black/60 text-white"}`}>{on ? "✓" : "+"}</span>
                    <span aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2.5 pb-2.5 pt-6 text-left text-[13px] font-bold text-white">{c.month}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button type="button" disabled={chosen.length === 0} onClick={() => setMode("play")} className={ctaClass(xmas)}>Make my recap</button>
            <span aria-live="polite" className="text-fg-muted">{error || (chosen.length > 0 ? `${chosen.length} ${chosen.length === 1 ? "clip" : "clips"}, about ${seconds} seconds` : "")}</span>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-7 p-5 sm:p-8 md:flex-row md:gap-11">
          <Player key={run} clips={chosen} season={season} onRestart={() => setRun(run + 1)} />
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <h2 className="m-0 text-[30px] font-extrabold tracking-[-0.035em] sm:text-[38px]">Your recap is ready</h2>
            <p className="m-0 max-w-[52ch] text-base leading-normal text-fg-muted">
              This is a quick look. In the editor it’s a normal project of about {seconds} seconds, so you can add music, change the titles and export it.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button type="button" disabled={opening} onClick={openEditor} className={ctaClass(xmas)}>{opening ? "Opening the editor…" : "Open in the editor"}</button>
              <button type="button" onClick={() => setRun(run + 1)} className={quietClass}>Play again</button>
              <button type="button" onClick={() => setMode("pick")} className={quietClass}>Swap clips</button>
            </div>
            <p aria-live="polite" className="m-0 min-h-5 text-sm text-error">{error}</p>
          </div>
        </div>
      )}
    </HolidayDialog>
  );
}
