"use client";

// Picture pickers for text and caption animations: each preset is a small
// tile with "Aa" that plays the animation while hovered (and once when
// picked), driven by the same getTextMotion() the canvas uses, so the tile
// moves exactly like the clip will. Replaces a row of name-only pills.

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { getTextMotion, type AnimatableClip } from "../../text/textAnimations";

type Kind = "entrance" | "loop" | "exit";

/** One play-through of the demo, in seconds. */
const CYCLE = 1.6;

function demoClip(kind: Kind, type: string): AnimatableClip {
  if (kind === "entrance") return { timelineStart: 0, duration: CYCLE, entrance: { type, duration: 0.7, delay: 0.15 } as AnimatableClip["entrance"] };
  if (kind === "exit") return { timelineStart: 0, duration: CYCLE, exit: { type, duration: 0.7, delay: 0.25 } as AnimatableClip["exit"] };
  return { timelineStart: 0, duration: CYCLE, loop: { type, speed: 1 } as AnimatableClip["loop"] };
}

function useCycleClock(running: boolean): number {
  const [t, setT] = useState(CYCLE);
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setT(((now - start) / 1000) % CYCLE);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setT(CYCLE);
    };
  }, [running]);
  return t;
}

function Demo({ kind, type, running }: { kind: Kind; type: string; running: boolean }) {
  const t = useCycleClock(running && kind !== "loop");
  if (type === "none") return <span className="text-[18px] font-extrabold text-editor-text-faint">Aa</span>;
  const m = getTextMotion(demoClip(kind, type), kind === "exit" && !running ? 0 : t);
  const text = m.typewriterProgress !== undefined ? "Aa".slice(0, Math.round(m.typewriterProgress * 2)) || " " : "Aa";
  // The canvas moves text by up to 40px; the tile is ~5x smaller.
  const transform = m.transformExtra.replace(/translateY\((-?[\d.]+)px\)/, (_, px) => `translateY(${Number(px) / 2.5}px)`);
  return (
    <motion.span
      className="inline-block text-[18px] font-extrabold text-editor-text"
      style={{ ...m.style, opacity: m.opacityMultiplier, transform: transform || undefined }}
      animate={kind === "loop" && running ? m.loopAnimate : undefined}
      transition={kind === "loop" && running ? m.loopTransition : undefined}
    >
      {text}
    </motion.span>
  );
}

export default function MotionPresetTiles<K extends string>({
  kind,
  presets,
  value,
  onChange,
}: {
  kind: Kind;
  presets: Record<K, { label: string }>;
  value: K;
  onChange: (key: K) => void;
}) {
  const [hover, setHover] = useState<K | null>(null);
  // Play the picked preset once so a click (or a tap on touch) shows it too.
  const [played, setPlayed] = useState<K | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={`${kind} animation`}>
      {(Object.keys(presets) as K[]).map((key) => {
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => {
              onChange(key);
              setPlayed(key);
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => setPlayed(null), CYCLE * 1000);
            }}
            onPointerEnter={() => setHover(key)}
            onPointerLeave={() => setHover((h) => (h === key ? null : h))}
            onFocus={() => setHover(key)}
            onBlur={() => setHover((h) => (h === key ? null : h))}
            className="group flex flex-col text-left cursor-pointer"
          >
            <span
              className={`editor-tile relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-editor-md border bg-editor-card ${
                active ? "border-editor-accent ring-2 ring-editor-accent/60" : "border-editor-border group-hover:border-editor-accent/40"
              }`}
            >
              <Demo kind={kind} type={key} running={hover === key || played === key} />
            </span>
            <span className={`mt-1 truncate text-[11.5px] font-medium ${active ? "text-editor-accent" : "text-editor-text-muted group-hover:text-editor-text"}`}>
              {presets[key].label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
