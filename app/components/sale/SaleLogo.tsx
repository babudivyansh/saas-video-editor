import type { CSSProperties } from "react";
import type { SaleSeason } from "./sale-season";
import { MARK_PATH, WORDMARK_NO_LAST_O_PATH, WORDMARK_PATH } from "./sale-logo-paths";
import s from "./sale-brand.module.css";

export const CONFETTI = ["#c8ff55", "#ff4dc4", "#4ea8ff", "#ff7a45", "#ffd23f"];

// [x, drift, rotation, duration, delay]
const FALLING: number[][] = [
  [19, -14, 476, 6.13, -0.35],
  [86, 13, 360, 5.32, -3.64],
  [134, 7, 363, 5.34, -1.99],
  [182, 10, 273, 4.71, -4.37],
  [225, -2, 216, 4.31, -2.63],
  [278, 1, 442, 5.90, -0.68],
  [324, 4, 407, 5.65, -4.72],
  [371, -8, 473, 6.11, -2.45],
  [415, -10, 300, 4.90, -4.77],
  [450, 3, 288, 4.82, -3.61],
  [505, -11, 463, 6.04, -1.16],
  [547, -15, 353, 5.27, -4.65],
  [603, -8, 216, 4.32, -2.11],
  [643, -17, 477, 6.14, -0.84],
  [683, -4, 285, 4.80, -3.48],
  [727, -13, 359, 5.32, -2.09],
];
// Confetti resting on the top edge of the mark: [x, y]
const RESTING: number[][] = [[10, 4], [38, 4], [66, 20], [96, 36], [124, 52]];

export function pieceStyle([x, dx, r, d, delay]: number[]): CSSProperties {
  return {
    transformOrigin: `${x}px 0px`,
    "--dx": `${dx}px`,
    "--r": `${r}deg`,
    "--d": `${d}s`,
    "--delay": `${delay}s`,
  } as CSSProperties;
}

type Props = { season: Exclude<SaleSeason, null>; height?: number; wordmarkColor?: string };

export function SaleLogo({ season, height = 40, wordmarkColor = "#f5f7f4" }: Props) {
  const christmas = season === "christmas";
  return (
    <svg className={s.svg} role="img" aria-label="Clipiro" width={(height * 760) / 261} height={height} viewBox="0 0 760 261">
      {!christmas &&
        FALLING.map((p, i) => (
          <g key={i} className={s.fall} style={pieceStyle(p)}>
            <rect x={p[0] - 7} y={-9} width={14} height={22} rx={2} fill={CONFETTI[i % 5]} />
          </g>
        ))}
      <path d={MARK_PATH} fill="#20d68a" />
      <path fillRule="evenodd" d={christmas ? WORDMARK_NO_LAST_O_PATH : WORDMARK_PATH} fill={wordmarkColor} />
      {christmas ? (
        <g className={s.swing} style={{ transformOrigin: "721px 36px" }}>
          <path d="M721 36V92" stroke="#ffd23f" strokeWidth={4} />
          <rect x={709} y={88} width={24} height={18} rx={4} fill="#ffd23f" />
          <circle cx={721} cy={150} r={45} fill="#e5262b" />
          <circle cx={721} cy={150} r={25} fill="#8d0d15" />
          <path d="M687 142A35 35 0 0 1 711 116" stroke="#ffb3ae" strokeWidth={7} strokeLinecap="round" fill="none" />
        </g>
      ) : (
        RESTING.map(([x, y], i) => (
          <rect key={i} x={x - 7} y={y - 7} width={13} height={20} rx={3} fill={CONFETTI[i]} transform={`rotate(${i * 47} ${x} ${y})`} />
        ))
      )}
    </svg>
  );
}
