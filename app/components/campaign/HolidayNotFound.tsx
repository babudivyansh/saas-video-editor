"use client";

// The 404 page during the sales (approved mockup, 22 Dec 2026): throw
// snowballs at the numbers (Christmas) or pop them like balloons (New Year).
// Any other time it renders the ordinary 404 passed as children. The page's
// real links stay plain links, so the game never gets in the way of leaving.

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import NotFoundSecondaryLink from "@/app/components/NotFoundSecondaryLink";
import { Confetti, Snowfall } from "./HolidayDecor";
import { useHolidayTheme } from "./holidayTheme";
import { useReducedMotion } from "./HolidayEffects";
import { playJingle } from "./holidaySound";
import s from "./holiday.module.css";

const DIGITS = ["4", "0", "4"];
const TILT = [-7, 3, 8];
const NY_COLOR = ["text-[#ff4dc4]", "text-[#071006]", "text-[#4ea8ff]"];
const BIT_BG = ["bg-[#071006]", "bg-[#ff4dc4]", "bg-[#4ea8ff]", "bg-[#ff7a45]"];
const SNOWBALLS_TO_FALL = 3;

interface Throw { id: number; x: number; y: number; from: { x: number; y: number }; landed: boolean }

export default function HolidayNotFound({ children }: { children: React.ReactNode }) {
  const season = useHolidayTheme();
  const reduced = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const [hits, setHits] = useState([0, 0, 0]);
  const [shaking, setShaking] = useState(-1);
  const [throws, setThrows] = useState<Throw[]>([]);
  const n = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => { const all = timers.current; return () => all.forEach(clearTimeout); }, []);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); }, []);

  if (!season) return <>{children}</>;
  const xmas = season === "xmas";
  const need = xmas ? SNOWBALLS_TO_FALL : 1;
  const down = hits.map((h) => h >= need);
  const all = down.every(Boolean);

  const toss = (digit: number, clientX: number, clientY: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const id = ++n.current;
    const x = clientX - box.left, y = clientY - box.top;
    const fly = xmas && !reduced;
    setThrows((t) => [...t.slice(-7), { id, x, y, from: { x: box.width / 2 - x, y: box.height - y }, landed: !fly }]);
    later(() => {
      setThrows((t) => t.map((b) => (b.id === id ? { ...b, landed: true } : b)));
      if (digit >= 0) {
        setShaking(digit);
        later(() => setShaking(-1), 420);
        setHits((h) => {
          const next = h.map((v, i) => (i === digit ? v + 1 : v));
          if (next.every((v) => v >= need) && !h.every((v) => v >= need)) playJingle(season);
          return next;
        });
      }
      later(() => setThrows((t) => t.filter((b) => b.id !== id)), 760);
    }, fly ? 400 : 0);
  };

  return (
    <main
      id="main"
      tabIndex={-1}
      className={`relative flex min-h-[78vh] flex-col items-center justify-center overflow-hidden px-4 py-14 text-center font-sans outline-none ${xmas ? `${s.lostSky} text-white` : "bg-[#c8ff55] text-[#071006]"}`}
    >
      {xmas ? <Snowfall count={46} fall={860} /> : <Confetti count={46} fall={860} />}
      {xmas && (
        <svg aria-hidden="true" width="100%" viewBox="0 0 1440 330" preserveAspectRatio="none" className="absolute bottom-0 left-0 h-[500px] sm:h-[470px]">
          <path d="M0 120Q240 10 520 96T1040 70T1440 110V330H0Z" fill="#8fb6cf" />
          <path d="M120 150l34-90 34 90ZM1210 130l40-104 40 104ZM1300 146l28-74 28 74Z" fill="#0f5a3e" />
          <path d="M0 180Q340 90 700 160T1440 150V330H0Z" fill="#dcebf5" />
          <path d="M0 250Q420 180 820 236T1440 220V330H0Z" fill="#fff" />
        </svg>
      )}
      <div
        ref={stage}
        onClick={(e) => toss(-1, e.clientX, e.clientY)}
        className="absolute inset-0 cursor-crosshair"
        aria-hidden="true"
      />
      <div className="relative flex select-none justify-center gap-3 sm:gap-8">
        {DIGITS.map((d, i) => (
          <button
            key={i}
            type="button"
            disabled={down[i]}
            aria-label={`${xmas ? "Throw a snowball at" : "Pop"} the ${["first 4", "0", "second 4"][i]}`}
            onClick={(e) => {
              e.stopPropagation();
              // Keyboard "clicks" carry no position: aim for the middle.
              const r = e.currentTarget.getBoundingClientRect();
              toss(i, e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2);
            }}
            className="cursor-crosshair rounded-3xl outline-none focus-visible:ring-4 focus-visible:ring-current disabled:pointer-events-none"
          >
            <span
              className={`block text-[34vw] font-black leading-[0.86] tracking-[-0.05em] sm:text-[clamp(180px,24vw,330px)] ${xmas ? s.snowDigit : NY_COLOR[i]} ${down[i] ? (xmas ? s.topple : s.popIt) : shaking === i ? s.hitShake : xmas ? "" : s.float}`}
              style={{ ["--t" as string]: `${TILT[i]}deg`, rotate: `${TILT[i]}deg`, opacity: xmas ? 1 - hits[i] * 0.12 : 1 } as CSSProperties}
            >
              {d}
            </span>
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
        {throws.map((t) => (
          <div key={t.id} className="absolute" style={{ left: t.x, top: t.y }}>
            {!t.landed ? (
              <span className={s.snowball} style={{ ["--sx" as string]: `${t.from.x}px`, ["--sy" as string]: `${t.from.y}px` } as CSSProperties} />
            ) : !reduced && Array.from({ length: 16 }, (_, i) => {
              const a = (i / 16) * Math.PI * 2, d = 50 + ((i * 37) % 80);
              return (
                <span
                  key={i}
                  className={`${s.bit} ${xmas ? "h-2.5 w-2.5 rounded-full bg-white/95" : `h-[15px] w-[9px] rounded-[2px] ${BIT_BG[i % 4]}`}`}
                  style={{ ["--dx" as string]: `${Math.cos(a) * d}px`, ["--dy" as string]: `${Math.sin(a) * d + 30}px`, ["--rot" as string]: `${i * 40}deg` } as CSSProperties}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className={`relative mt-10 ${xmas ? "text-[#0a1c33]" : ""}`}>
        <h1 className="m-0 text-[32px] font-extrabold leading-[1.05] tracking-[-0.04em] sm:text-[44px]" aria-live="polite">
          {all ? (xmas ? "Nice arm" : "All popped") : xmas ? "This page got lost in the snow" : "This page stayed in 2026"}
        </h1>
        <p className="mb-6 mt-2.5 text-[17px] opacity-90">
          {all ? "Still no page here, but that was fun." : xmas ? "Knock the numbers over with snowballs, or head back." : "Pop the balloons, or head back."}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/" className={`inline-flex h-11 items-center rounded-full px-5 text-sm font-bold no-underline ${xmas ? "bg-[#0a1c33] text-white" : "bg-[#071006] text-[#c8ff55]"}`}>Back to home</Link>
          {all ? (
            <button type="button" onClick={() => setHits([0, 0, 0])} className="h-11 rounded-full bg-black/10 px-5 text-sm font-bold hover:bg-black/15">Set them up again</button>
          ) : (
            <span className={s.darkLink}><NotFoundSecondaryLink /></span>
          )}
        </div>
      </div>
    </main>
  );
}
