import { useId, type ReactNode } from "react";
import type { SaleSeason } from "./sale-season";
import { CONFETTI, pieceStyle } from "./SaleLogo";
import s from "./sale-brand.module.css";

// [x, drift, rotation, duration, delay]
const FALLING: number[][] = [
  [7, -19, 255, 3.71, -0.59],
  [33, -20, 491, 5.05, -3.55],
  [44, 9, 324, 4.10, -1.34],
  [65, 13, 293, 3.93, -3.73],
  [78, 5, 221, 3.52, -1.98],
  [103, -6, 254, 3.71, -0.56],
  [119, 19, 423, 4.66, -4.07],
  [137, 18, 293, 3.93, -1.43],
  [151, 23, 328, 4.13, -0.28],
  [172, -11, 442, 4.77, -3.56],
  [184, 14, 453, 4.83, -1.36],
];
// Confetti pile at the bottom of the globe: [x, y]
const PILE: number[][] = [[34, 170], [52, 176], [70, 172], [88, 180], [106, 174], [124, 181], [142, 173], [162, 170], [60, 188], [80, 192], [100, 190], [120, 193], [140, 187]];

type Props = {
  season: Exclude<SaleSeason, null>;
  /** Avatar diameter in px. The decoration draws outside this box and never changes layout size. */
  size: number;
  /** The existing avatar, photo or initials, filling its parent. */
  children: ReactNode;
  /** Pass for initials avatars only: redraws the letters above the confetti so they stay readable. */
  initials?: string;
  initialsColor?: string;
};

export function SaleAvatarFrame({ season, size, children, initials, initialsColor = "#04130c" }: Props) {
  const clip = `globe-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const christmas = season === "christmas";
  return (
    <span className={christmas ? `${s.frame} ${s.frameSwing}` : s.frame} style={{ width: size, height: size }}>
      <span className={s.content} style={{ display: "block" }}>{children}</span>
      <svg className={s.overlay} viewBox="0 0 200 200" aria-hidden="true">
        {christmas ? (
          <>
            <path d="M100 -62V-26" stroke="#ffd23f" strokeWidth={5} />
            <rect x={82} y={-28} width={36} height={24} rx={6} fill="#ffd23f" />
            <circle cx={100} cy={100} r={104} fill="none" stroke="#e5262b" strokeWidth={16} />
            <path d="M20.8 78.8A82 82 0 0 1 65.3 25.7" stroke="#fff" strokeWidth={8} strokeLinecap="round" fill="none" opacity={0.6} />
          </>
        ) : (
          <>
            <clipPath id={clip}><circle cx={100} cy={100} r={100} /></clipPath>
            <g clipPath={`url(#${clip})`}>
              {FALLING.map((p, i) => (
                <g key={i} className={s.globe} style={pieceStyle(p)}>
                  <rect x={p[0] - 7} y={-9} width={13} height={21} rx={2} fill={CONFETTI[i % 5]} />
                </g>
              ))}
              {PILE.map(([x, y], i) => (
                <rect key={i} x={x - 9} y={y - 6} width={18} height={11} rx={2.5} fill={CONFETTI[i % 5]} transform={`rotate(${i * 53} ${x} ${y})`} />
              ))}
              {initials && (
                <text x={100} y={100} dominantBaseline="central" textAnchor="middle" fontSize={68} fontWeight={800} fill={initialsColor}>
                  {initials}
                </text>
              )}
            </g>
            <circle cx={100} cy={100} r={106} fill="none" stroke="#e6f3ff" strokeWidth={7} />
            <path d="M19.2 70.6A86 86 0 0 1 63.7 22.1" stroke="#fff" strokeWidth={8} strokeLinecap="round" fill="none" opacity={0.75} />
          </>
        )}
      </svg>
    </span>
  );
}
