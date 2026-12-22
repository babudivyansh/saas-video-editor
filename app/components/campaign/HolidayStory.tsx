"use client";

// The Wrapped story: a 1080 × 1920 picture of the user's year for Instagram
// Stories and WhatsApp Status. Drawn on a canvas in the browser, so what is on
// screen is exactly the file they share or save; nothing is uploaded.
//
// A website can't post into Instagram directly. On phones "Share story" opens
// the phone's own share sheet with the picture attached (Instagram, WhatsApp
// and the rest are in it); elsewhere people save the picture.

import { useEffect, useRef, useState } from "react";
import type { HolidaySeason } from "./HolidayDecor";
import { HolidayDialog, ctaClass, quietClass } from "./HolidayDialog";

export interface StoryData {
  videos: number;
  clips: number;
  shortMinutes: number;
  best: { title: string | null; score: number | null; thumbnailUrl: string | null } | null;
}

const W = 1080;
const H = 1920;

interface Look { name: string; swatch: string; stops: [number, string][]; ink: string }
const LOOKS: Record<HolidaySeason, Look[]> = {
  xmas: [
    { name: "Snowy night", swatch: "bg-gradient-to-b from-[#0a2036] via-[#123f5c] to-[#0f3a2a] text-white", stops: [[0, "#0a2036"], [0.55, "#123f5c"], [1, "#0f3a2a"]], ink: "#ffffff" },
    { name: "Wrapped red", swatch: "bg-gradient-to-br from-[#e0261b] to-[#8a0d0d] text-white", stops: [[0, "#e0261b"], [1, "#8a0d0d"]], ink: "#ffffff" },
    { name: "Gold foil", swatch: "bg-gradient-to-br from-[#ffe58a] via-[#ffd23f] to-[#d99a00] text-[#1a1200]", stops: [[0, "#ffe58a"], [0.45, "#ffd23f"], [1, "#d99a00"]], ink: "#1a1200" },
  ],
  ny: [
    { name: "Lime", swatch: "bg-[#c8ff55] text-[#071006]", stops: [[0, "#c8ff55"], [1, "#c8ff55"]], ink: "#071006" },
    { name: "Midnight", swatch: "bg-gradient-to-b from-[#0b0820] via-[#1c1147] to-[#3a1458] text-white", stops: [[0, "#0b0820"], [0.6, "#1c1147"], [1, "#3a1458"]], ink: "#ffffff" },
    { name: "Pink pop", swatch: "bg-[#ff4dc4] text-[#1c0414]", stops: [[0, "#ff4dc4"], [1, "#ff4dc4"]], ink: "#1c0414" },
  ],
};
const PAPER = ["#c8ff55", "#ff4dc4", "#4ea8ff", "#ff7a45", "#ffffff"];

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = out[out.length - 1];
    if (last !== undefined && g.measureText(`${last} ${word}`).width <= max) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  const kept = out.slice(0, lines).map((l) => { let v = l; while (v.length > 1 && g.measureText(v).width > max) v = v.slice(0, -1); return v; });
  if (out.length > lines) kept[lines - 1] = `${kept[lines - 1].replace(/[\s.,]+$/, "")}…`;
  return kept;
}

function draw(g: CanvasRenderingContext2D, o: {
  season: HolidaySeason; look: Look; data: StoryData; name: string; numbers: boolean; best: boolean;
  thumb: HTMLImageElement | null; logo: HTMLImageElement | null; font: string;
}) {
  const { look, data } = o;
  const f = (weight: number, size: number) => { g.font = `${weight} ${size}px ${o.font}`; };
  const bg = g.createLinearGradient(0, 0, W * 0.35, H);
  look.stops.forEach(([at, c]) => bg.addColorStop(at, c));
  g.globalAlpha = 1;
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Snow or confetti: always the same scatter, so toggling doesn't reshuffle it.
  let x = 11;
  const rnd = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
  for (let i = 0; i < 80; i++) {
    const px = rnd() * W, py = rnd() * H, size = rnd(), turn = rnd() * 3;
    g.globalAlpha = 0.25 + rnd() * 0.5;
    if (o.season === "xmas") { g.fillStyle = "#ffffff"; g.beginPath(); g.arc(px, py, 3 + size * 8, 0, 7); g.fill(); }
    else {
      const c = PAPER[i % PAPER.length];
      if (c === look.stops[0][1]) continue;
      g.save(); g.translate(px, py); g.rotate(turn); g.fillStyle = c; g.fillRect(-8 - size * 6, -14, 16 + size * 12, 28); g.restore();
    }
  }

  const pad = 84;
  g.globalAlpha = 1;
  g.fillStyle = look.ink;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  f(800, 42);
  g.fillText(wrap(g, o.name, W - pad * 2, 1)[0], pad, 170);
  f(800, 158);
  g.letterSpacing = "-7px";
  g.fillText("My 2026,", pad - 6, 350);
  g.fillText("in clips", pad - 6, 502);
  g.letterSpacing = "0px";

  if (o.numbers) {
    const rows: [number, string][] = [
      [data.videos, data.videos === 1 ? "video dropped in" : "videos dropped in"],
      [data.clips, data.clips === 1 ? "clip made" : "clips made"],
      [data.shortMinutes, "minutes of shorts"],
    ];
    rows.forEach(([v, label], i) => {
      const y = 660 + i * 124;
      const n = v.toLocaleString("en-IN");
      g.globalAlpha = 1;
      f(800, 104);
      g.fillText(n, pad, y);
      const nw = g.measureText(n).width;
      g.globalAlpha = 0.85;
      f(600, 44);
      g.fillText(label, pad + nw + 26, y);
    });
  }

  if (o.best && data.best) {
    const y = 1130, h = 460;
    g.globalAlpha = look.ink === "#ffffff" ? 0.14 : 0.12;
    g.fillStyle = look.ink === "#ffffff" ? "#ffffff" : "#000000";
    g.beginPath(); g.roundRect(pad - 24, y, W - (pad - 24) * 2, h, 54); g.fill();
    g.globalAlpha = 1;
    const tw = 230, th = 400, tx = pad + 6, ty = y + 30;
    if (o.thumb) {
      g.save();
      g.beginPath(); g.roundRect(tx, ty, tw, th, 32); g.clip();
      const k = Math.max(tw / o.thumb.width, th / o.thumb.height);
      g.drawImage(o.thumb, tx + (tw - o.thumb.width * k) / 2, ty + (th - o.thumb.height * k) / 2, o.thumb.width * k, o.thumb.height * k);
      g.restore();
    }
    const left = o.thumb ? tx + tw + 44 : tx + 20;
    g.fillStyle = look.ink;
    g.globalAlpha = 0.8;
    f(700, 36);
    g.fillText("Best clip", left, ty + 62);
    g.globalAlpha = 1;
    f(800, 52);
    const lines = wrap(g, data.best.title?.trim() || "My top moment", W - pad - 10 - left, 4);
    lines.forEach((l, i) => g.fillText(l, left, ty + 130 + i * 60));
    if (data.best.score !== null) {
      const label = `Score ${data.best.score}`;
      f(800, 36);
      const sw = g.measureText(label).width + 56, sy = ty + 130 + lines.length * 60 - 26;
      g.fillStyle = look.ink === "#ffffff" ? "#c8ff55" : look.ink;
      g.beginPath(); g.roundRect(left, sy, sw, 66, 33); g.fill();
      g.fillStyle = look.ink === "#ffffff" ? "#071006" : "#ffffff";
      g.fillText(label, left + 28, sy + 46);
    }
  }

  // Kept clear of the bottom ~200px, where Stories and Status put their own bar.
  g.fillStyle = "#050908";
  g.beginPath(); g.roundRect(pad - 24, 1640, 300, 96, 34); g.fill();
  if (o.logo) { const lh = 58, lw = Math.min(248, (o.logo.width / o.logo.height) * lh); g.drawImage(o.logo, pad + 2, 1640 + (96 - lh) / 2, lw, lh); }
  g.fillStyle = look.ink;
  g.textAlign = "right";
  f(800, 40);
  g.fillText("clipiro.com", W - pad + 10, 1702);
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onChange} className="flex min-h-[52px] w-full items-center justify-between px-4 text-left text-[15px] text-fg">
      {label}
      <span aria-hidden="true" className={`block h-[26px] w-11 rounded-full p-[3px] transition-colors ${on ? "bg-[#20d68a]" : "bg-white/20"}`}>
        <span className={`block h-5 w-5 rounded-full bg-white/95 transition-transform ${on ? "translate-x-[18px]" : ""}`} />
      </span>
    </button>
  );
}

export function HolidayStory({ season, data, name, onClose }: { season: HolidaySeason; data: StoryData; name: string; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [look, setLook] = useState(0);
  const [numbers, setNumbers] = useState(true);
  const [best, setBest] = useState(!!data.best);
  const [art, setArt] = useState<{ thumb: HTMLImageElement | null; logo: HTMLImageElement | null } | null>(null);
  const [note, setNote] = useState("");
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    let live = true;
    void Promise.all([
      data.best?.thumbnailUrl ? loadImage("/api/holiday/wrapped/image") : Promise.resolve(null),
      loadImage("/logo-emerald.png"),
      document.fonts?.ready,
    ]).then(([thumb, logo]) => { if (live) setArt({ thumb, logo }); });
    const t = setTimeout(() => {
      try { setCanShare(!!navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] })); } catch { /* no sharing */ }
    }, 0);
    return () => { live = false; clearTimeout(t); };
  }, [data.best?.thumbnailUrl]);

  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g || !art) return;
    draw(g, { season, look: LOOKS[season][look], data, name, numbers, best, ...art, font: getComputedStyle(document.body).fontFamily || "sans-serif" });
  }, [season, look, data, name, numbers, best, art]);

  const file = async () => {
    const blob = await new Promise<Blob | null>((r) => canvas.current?.toBlob(r, "image/png"));
    if (!blob) throw new Error("no image");
    return new File([blob], "clipiro-2026.png", { type: "image/png" });
  };
  const share = async () => {
    try {
      await navigator.share({ files: [await file()], title: "My 2026 in clips" });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("Couldn’t open the share sheet. Save the image instead.");
    }
  };
  const save = async () => {
    try {
      const url = URL.createObjectURL(await file());
      const a = document.createElement("a");
      a.href = url;
      a.download = "clipiro-2026.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote("Saved as clipiro-2026.png");
    } catch {
      setNote("Couldn’t make the image. Try again.");
    }
  };

  const xmas = season === "xmas";
  return (
    <HolidayDialog label="Share your year" onClose={onClose} className="max-w-[920px] bg-surface-1 text-fg ring-1 ring-line-strong">
      <div className="flex flex-col items-center gap-7 p-5 sm:p-8 md:flex-row md:gap-11">
        <canvas ref={canvas} width={W} height={H} role="img" aria-label="Your year as a story picture" className="h-auto w-[min(62vw,240px)] flex-none rounded-[22px] bg-surface-3 shadow-[0_24px_60px_rgba(0,0,0,0.6)] md:w-[min(340px,46vh)]" />
        <div className="flex w-full min-w-0 flex-1 flex-col gap-5">
          <div>
            <h2 className="m-0 text-[30px] font-extrabold leading-[1.08] tracking-[-0.035em] sm:text-[38px]">Your year is ready to post</h2>
            <p className="m-0 mt-2.5 text-base leading-normal text-fg-muted">Sized for Instagram Stories and WhatsApp Status.</p>
          </div>
          <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Look">
            {LOOKS[season].map((k, i) => (
              <button key={k.name} type="button" aria-pressed={i === look} onClick={() => setLook(i)} className={`flex h-[74px] items-end rounded-[14px] p-2.5 text-left text-[13px] font-extrabold ${k.swatch} ${i === look ? "ring-[3px] ring-fg ring-offset-2 ring-offset-surface-1" : ""}`}>{k.name}</button>
            ))}
          </div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-white/5 ring-1 ring-line">
            <Toggle on={numbers} label="Show my numbers" onChange={() => setNumbers(!numbers)} />
            {data.best && <Toggle on={best} label="Show my best clip" onChange={() => setBest(!best)} />}
          </div>
          <div className="flex flex-wrap gap-2.5">
            {canShare && <button type="button" disabled={!art} onClick={share} className={`${ctaClass(xmas)} flex-1`}>Share story</button>}
            <button type="button" disabled={!art} onClick={save} className={`${canShare ? quietClass : ctaClass(xmas)} flex-1`}>Save image</button>
          </div>
          <p aria-live="polite" className="m-0 min-h-5 text-sm text-fg-muted">{note}</p>
        </div>
      </div>
    </HolidayDialog>
  );
}
