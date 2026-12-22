"use client";

// Sale hats worn by the Clipiro logo and the user's avatar while a holiday
// sale is live: a plush Santa hat for Christmas, a foil party hat for New
// Year. Drawn in SVG with real shading (fold shadow, fur trim, foil fringe,
// tinsel pom-pom) — the approved playground design, 22 Dec 2026.
//
//   <WithHolidayHat size={44} className="-left-3 -top-6">…logo…</WithHolidayHat>
//
// Outside both sales the wrapper renders its children only.

import { useId } from "react";
import { useHolidaySeason, type HolidaySeason } from "./HolidayDecor";
import s from "./holiday.module.css";

export function HolidayHat({ kind, size }: { kind: HolidaySeason; size: number }) {
  const uid = useId().replace(/:/g, "");
  const id = (n: string) => `${n}${uid}`;
  return kind === "xmas" ? (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 4 132 124" className="block overflow-visible">
      <defs>
        <linearGradient id={id("sv")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff5a52" /><stop offset=".45" stopColor="#d81f26" /><stop offset="1" stopColor="#7c0a10" />
        </linearGradient>
        <linearGradient id={id("ss")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".35" />
        </linearGradient>
        <radialGradient id={id("sf")} cx=".4" cy=".35" r=".8">
          <stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#f1f4f8" /><stop offset="1" stopColor="#c9d3df" />
        </radialGradient>
      </defs>
      <ellipse cx="56" cy="104" rx="44" ry="6" fill="#000" opacity=".25" />
      <path d="M16 88 C 18 58, 36 28, 66 18 C 86 12, 104 22, 108 42 C 100 36, 90 34, 84 38 C 90 54, 96 72, 98 88 Z" fill={`url(#${id("sv")})`} />
      <path d="M84 38 C 90 54, 96 72, 98 88 L 70 88 C 72 66, 76 50, 84 38 Z" fill={`url(#${id("ss")})`} />
      <path d="M30 70 C 36 50, 48 34, 64 26" stroke="#ff8a80" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".55" />
      <path d="M8 86 q6 -7 12 -1 q6 -7 12 -1 q6 -7 12 -1 q6 -7 12 -1 q6 -7 12 -1 q6 -7 12 -1 q6 -7 12 -1 q6 -7 10 0 l2 14 q-6 7 -12 1 q-6 7 -12 1 q-6 7 -12 1 q-6 7 -12 1 q-6 7 -12 1 q-6 7 -12 1 q-6 7 -12 1 q-6 6 -10 -1 Z" fill={`url(#${id("sf")})`} />
      <path d="M14 92 h86" stroke="#c9d3df" strokeWidth="1.2" strokeDasharray="2 5" opacity=".7" />
      <g className={s.pompom} style={{ transformOrigin: "108px 46px" }}>
        <circle cx="108" cy="46" r="13" fill={`url(#${id("sf")})`} />
        <circle cx="98" cy="42" r="5" fill="#fff" /><circle cx="116" cy="38" r="5" fill="#fff" />
        <circle cx="119" cy="50" r="4.5" fill="#f1f4f8" /><circle cx="104" cy="57" r="5" fill="#eef2f6" />
        <circle cx="96" cy="51" r="4" fill="#fff" /><circle cx="108" cy="34" r="4.5" fill="#fff" />
      </g>
    </svg>
  ) : (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 120 120" className="block overflow-visible">
      <defs>
        <linearGradient id={id("pb")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#e9ff9e" /><stop offset=".35" stopColor="#c8ff55" /><stop offset=".75" stopColor="#93d22a" /><stop offset="1" stopColor="#5d8f10" />
        </linearGradient>
        <linearGradient id={id("pf")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff3c4" /><stop offset=".3" stopColor="#ffd23f" /><stop offset=".6" stopColor="#e0a800" /><stop offset="1" stopColor="#ffe680" />
        </linearGradient>
        <linearGradient id={id("ps")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" /><stop offset=".4" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".3" />
        </linearGradient>
        <clipPath id={id("pc")}><path d="M60 14 L 94 96 Q 60 108 26 96 Z" /></clipPath>
      </defs>
      <ellipse cx="60" cy="106" rx="38" ry="6" fill="#000" opacity=".25" />
      <path d="M60 14 L 94 96 Q 60 108 26 96 Z" fill={`url(#${id("pb")})`} />
      <g clipPath={`url(#${id("pc")})`}>
        <path d="M10 44 Q 60 30 110 52" stroke="#ff4dc4" strokeWidth="7" fill="none" />
        <path d="M10 66 Q 60 52 110 74" stroke="#4ea8ff" strokeWidth="7" fill="none" />
        <path d="M10 88 Q 60 74 110 96" stroke="#ff4dc4" strokeWidth="7" fill="none" />
        <circle cx="52" cy="56" r="2.6" fill="#fff" /><circle cx="70" cy="78" r="2.6" fill="#fff" />
        <circle cx="46" cy="80" r="2.2" fill="#071006" /><circle cx="64" cy="40" r="2.2" fill="#071006" /><circle cx="80" cy="88" r="2.2" fill="#fff" />
        <path d="M60 14 L 94 96 Q 60 108 26 96 Z" fill={`url(#${id("ps")})`} />
      </g>
      <path d="M24 94 Q 60 108 96 94 L 98 101 Q 60 115 22 101 Z" fill={`url(#${id("pf")})`} />
      <path d="M24 101 l4 6 l4 -5 l4 6 l4 -5 l4 6 l4 -5 l4 6 l4 -5 l4 6 l4 -5 l4 6 l4 -5 l4 6 l4 -5 l4 6 l4 -5 l4 6 l2 -6 Z" fill="#ffd23f" />
      <path d="M28 98 Q 18 108 24 118" stroke="#d9d0b8" strokeWidth="1.2" fill="none" opacity=".8" />
      <g className={s.pompom} style={{ transformOrigin: "60px 13px" }}>
        <path d="M60 13 l-14 -7 M60 13 l14 -8 M60 13 l-6 -13 M60 13 l7 -13 M60 13 l-15 5 M60 13 l16 4 M60 13 l-10 -11 M60 13 l11 -11" stroke="#ff4dc4" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M60 13 l-12 -10 M60 13 l12 -10 M60 13 l0 -14 M60 13 l-14 1 M60 13 l14 0" stroke="#ffd23f" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="60" cy="13" r="5" fill="#ffd23f" />
      </g>
    </svg>
  );
}

/** Puts the season's hat on whatever it wraps. `className` positions the
 *  hat (absolute offsets such as "-left-3 -top-6"); the hat never takes
 *  clicks, so the logo link or avatar button under it still works. */
export function WithHolidayHat({ size, className = "", children }: { size: number; className?: string; children: React.ReactNode }) {
  const season = useHolidaySeason();
  if (!season) return <>{children}</>;
  return (
    <span className="relative inline-flex">
      {children}
      <span aria-hidden="true" className={`pointer-events-none absolute z-[2] ${s.hat} ${season === "ny" ? s.hatParty : s.hatSanta} ${className}`}>
        <HolidayHat kind={season} size={size} />
      </span>
    </span>
  );
}
