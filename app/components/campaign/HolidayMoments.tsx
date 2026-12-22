"use client";

// The waiting and empty moments, dressed for the sale (approved mockup,
// 22 Dec 2026). Each one falls back to what the page showed before when no
// sale is on, so the call sites stay the same all year.
//
//   HolidayPageLoader   a swinging ornament / the New Year ball drop
//   BulbProgress        a string of lights that comes on with real progress
//   HolidayEmpty        a sleeping snowman / party balloons for "no projects"
//
// The button spinner's snowflake and the frosted skeletons are plain CSS on
// `data-holiday`: see ui/Button.tsx, ui/Skeleton.tsx and globals.css.

import Link from "next/link";
import { HolidayHat } from "./HolidayHat";
import { Confetti, Snowfall } from "./HolidayDecor";
import { useHolidayTheme } from "./holidayTheme";
import s from "./holiday.module.css";

export function HolidayPageLoader({ children }: { children: React.ReactNode }) {
  const season = useHolidayTheme();
  if (!season) return <>{children}</>;
  return (
    <div role="status" className="flex min-h-[60vh] flex-col items-center justify-center gap-5 p-6 font-sans">
      {season === "xmas" ? (
        <svg width="130" height="180" viewBox="0 0 130 180" aria-hidden="true">
          <defs>
            <radialGradient id="holiday-orn" cx=".35" cy=".3" r=".9"><stop offset="0" stopColor="#ff9a92" /><stop offset=".4" stopColor="#e0261b" /><stop offset="1" stopColor="#6d0609" /></radialGradient>
          </defs>
          <g className={s.swing}>
            <path d="M65 0V62" stroke="#ffd23f" strokeWidth="2.5" />
            <rect x="55" y="60" width="20" height="13" rx="3" fill="#ffd23f" />
            <circle cx="65" cy="120" r="48" fill="url(#holiday-orn)" />
            <path d="M18 112Q65 134 112 112" stroke="#ffd23f" strokeWidth="5" fill="none" />
            <path d="M18 128Q65 150 112 128" stroke="#fff" strokeWidth="3" fill="none" opacity=".8" />
            <ellipse cx="46" cy="96" rx="9" ry="14" fill="#fff" opacity=".55" transform="rotate(28 46 96)" />
          </g>
        </svg>
      ) : (
        <svg width="130" height="196" viewBox="0 0 130 196" aria-hidden="true">
          <path d="M65 0V166" stroke="#7e8a85" strokeWidth="4" />
          <g className={s.ballDrop}>
            <circle cx="65" cy="26" r="24" fill="#c8ff55" />
            <path d="M41 26h48M65 2v48M47 12q18 12 36 0M47 40q18-12 36 0M53 5q-12 21 0 42M77 5q12 21 0 42" stroke="#5d8f10" strokeWidth="1.8" fill="none" />
            <circle cx="57" cy="16" r="5" fill="#fff" />
          </g>
          <g className={s.yearGlow}>
            <rect x="22" y="168" width="86" height="28" rx="8" fill="#ff4dc4" />
            <text x="65" y="188" textAnchor="middle" fontSize="19" fontWeight="800" fill="#1c0414">2027</text>
          </g>
        </svg>
      )}
      <span className="text-[15px] text-fg-muted">Getting your studio ready</span>
    </div>
  );
}

const BULBS = 12;
const BULB_FILL = {
  xmas: ["#ff5a52", "#ffd23f", "#20d68a", "#4ea8ff"],
  ny: ["#c8ff55", "#ff4dc4", "#4ea8ff", "#ff7a45"],
} as const;
const sag = (t: number) => 16 + 34 * Math.abs(Math.sin(t * Math.PI * 3));
const WIRE = Array.from({ length: 91 }, (_, i) => `${i ? "L" : "M"}${10 + i * 6} ${sag(i / 90).toFixed(1)}`).join("");

/** `children` is the page's own progress bar: it stays for screen readers and
 *  for the rest of the year; in a sale the lights are drawn above it. */
export function BulbProgress({ pct, children }: { pct: number; children: React.ReactNode }) {
  const season = useHolidayTheme();
  return (
    <>
      {season && (
        <svg width="100%" viewBox="0 0 560 100" aria-hidden="true" className="overflow-visible">
          <path d={WIRE} stroke="#3a4a43" strokeWidth="3" fill="none" />
          {Array.from({ length: BULBS }, (_, i) => {
            const t = (i + 0.5) / BULBS;
            const on = pct >= ((i + 1) / BULBS) * 100 - 0.5;
            const tint = BULB_FILL[season][i % 4];
            return (
              <g key={i} transform={`translate(${(10 + t * 540).toFixed(1)} ${(sag(t) + 2).toFixed(1)})`}>
                <circle cx="0" cy="17" r="24" fill={tint} opacity={on ? 0.28 : 0} />
                <rect x="-5" y="-4" width="10" height="9" rx="2" fill="#7e8a85" />
                <path d="M-9 8Q-11 24 0 32Q11 24 9 8Q0 0-9 8Z" fill={on ? tint : "#26322d"} />
              </g>
            );
          })}
        </svg>
      )}
      {children}
    </>
  );
}

export function HolidayEmpty({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  const season = useHolidayTheme();
  if (!season) return <>{children}</>;
  const xmas = season === "xmas";
  return (
    <section className={`relative mx-auto max-w-[760px] overflow-hidden rounded-[24px] font-sans ${xmas ? `${s.dusk} text-white` : "bg-[#c8ff55] text-[#071006]"}`}>
      {xmas ? <Snowfall count={26} fall={420} /> : <Confetti count={26} fall={420} />}
      <div className="relative flex flex-col items-center gap-6 p-7 text-center sm:flex-row sm:gap-8 sm:p-9 sm:text-left">
        {xmas ? (
          <div aria-hidden="true" className="relative h-[270px] w-[250px] flex-none">
            <svg width="250" height="270" viewBox="0 0 250 270">
              <defs><radialGradient id="holiday-snowman" cx=".38" cy=".3" r=".85"><stop offset="0" stopColor="#fff" /><stop offset=".65" stopColor="#e4eef6" /><stop offset="1" stopColor="#a9c2d6" /></radialGradient></defs>
              <ellipse cx="122" cy="252" rx="108" ry="14" fill="#cfe3ec" />
              <g className={s.breathe}>
                <path d="M54 168L14 128M26 141l-14 2M28 142l2-15M186 168l42-34M214 146l14 4" stroke="#7a5230" strokeWidth="6" strokeLinecap="round" />
                <circle cx="120" cy="196" r="58" fill="url(#holiday-snowman)" />
                <circle cx="120" cy="104" r="44" fill="url(#holiday-snowman)" />
                <path d="M80 134Q120 160 160 134L163 150Q120 176 77 150Z" fill="#e0261b" />
                <path d="M144 152l18 46-20 6-12-46Z" fill="#c21b14" />
                <path d="M94 98q8 7 16 0M130 98q8 7 16 0" stroke="#17201c" strokeWidth="4.5" fill="none" strokeLinecap="round" />
                <path d="M120 106l34 9-34 6Z" fill="#ff7a45" />
                <path d="M106 126q12 8 26 2" stroke="#17201c" strokeWidth="4" fill="none" strokeLinecap="round" />
                <circle cx="120" cy="190" r="5" fill="#17201c" /><circle cx="120" cy="214" r="5" fill="#17201c" />
              </g>
              <text x="182" y="76" fontSize="28" fontWeight="800" fill="#fff" className={s.zz}>z</text>
              <text x="198" y="56" fontSize="20" fontWeight="800" fill="#fff" className={`${s.zz} ${s.zzLate}`}>z</text>
            </svg>
            <span className="absolute left-[76px] top-[2px]"><HolidayHat kind="xmas" size={104} /></span>
          </div>
        ) : (
          <svg width="250" height="270" viewBox="0 0 250 270" aria-hidden="true" className="flex-none overflow-visible">
            <g className={s.float}>
              <path d="M70 140Q80 200 122 262M126 112Q120 190 122 262M184 138Q170 206 122 262" stroke="#071006" strokeWidth="2.5" fill="none" />
              <ellipse cx="70" cy="88" rx="44" ry="54" fill="#ff4dc4" /><ellipse cx="184" cy="86" rx="44" ry="54" fill="#4ea8ff" /><ellipse cx="126" cy="58" rx="46" ry="56" fill="#071006" />
              <g fill="#fff" opacity=".6">
                <ellipse cx="54" cy="66" rx="9" ry="15" transform="rotate(24 54 66)" /><ellipse cx="168" cy="64" rx="9" ry="15" transform="rotate(24 168 64)" /><ellipse cx="108" cy="34" rx="9" ry="15" transform="rotate(24 108 34)" />
              </g>
              <path d="M62 142h16l-8-9ZM118 114h16l-8-9ZM176 140h16l-8-9Z" fill="#071006" />
            </g>
          </svg>
        )}
        <div>
          <h2 className="m-0 text-[32px] font-extrabold leading-[1.05] tracking-[-0.035em]">{xmas ? "It’s quiet in here" : "A fresh year, a blank slate"}</h2>
          <p className="mb-5 mt-2.5 text-[15px] leading-normal opacity-90">
            {xmas ? "Drop in a long video and wake him up. Your first clips take a few minutes." : "Your first project starts with one long video."}
          </p>
          <Link href={href} className={`inline-flex h-12 items-center rounded-2xl px-6 font-extrabold no-underline ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#071006] text-[#c8ff55]"}`}>{label}</Link>
        </div>
      </div>
    </section>
  );
}
