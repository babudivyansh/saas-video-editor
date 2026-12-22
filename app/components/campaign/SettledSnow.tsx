"use client";

// Snow (Christmas) or confetti (New Year) that falls the last stretch onto a
// card and piles up on its top edge. Sweep the mouse across the top and it
// puffs away; click the card and it shakes loose. Approved mockup, 22 Dec 2026.
//
// Put it as a child of a `relative` box around the card (not inside an
// overflow-hidden one). It paints its own small canvas above the card, so it
// scrolls with the page, runs only while on screen, and never takes clicks.
// Renders nothing outside the sales. Reduced motion: a still layer of snow.

import { useEffect, useRef } from "react";
import type { HolidaySeason } from "./HolidayDecor";
import { useHolidayTheme } from "./holidayTheme";

const HEAD = 96; // px of falling room above the card
const FOOT = 5; // px over the card's top edge, so the pile looks seated
const STEP = 5;
const MAX_PILE = 20;
const CONFETTI = ["#c8ff55", "#ff4dc4", "#4ea8ff", "#ff7a45", "#ffffff"];

interface Flake { x: number; y: number; r: number; v: number; p: number; c: number; a: number }
interface Puff extends Omit<Flake, "v" | "p"> { vx: number; vy: number; life: number }

function start(canvas: HTMLCanvasElement, host: HTMLElement, season: HolidaySeason): () => void {
  const g = canvas.getContext("2d");
  if (!g) return () => {};
  const xmas = season === "xmas";
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 0;
  let pile: number[] = [];
  let stuck: { x: number; y: number; r: number; c: number }[] = [];
  let flakes: Flake[] = [];
  let puffs: Puff[] = [];
  let raf = 0;
  let last = 0;

  const edge = (i: number) => Math.min(1, i / 3, (pile.length - 1 - i) / 3);
  const flake = (y = -4): Flake => ({
    x: Math.random() * w, y, r: 1.2 + Math.random() * 2, v: 0.8 + Math.random() * 1.1,
    p: Math.random() * 6, c: Math.floor(Math.random() * 5), a: Math.random() * 3,
  });
  const resize = () => {
    const next = host.clientWidth;
    if (!next || next === w) return;
    w = next;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round((HEAD + FOOT) * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    pile = new Array<number>(Math.floor(w / STEP) + 1).fill(0);
    pile = pile.map((_, i) => 9 * (0.75 + 0.3 * Math.sin(i * 0.21 + w) + 0.15 * Math.random()) * edge(i));
    stuck = Array.from({ length: Math.floor(w / 9) }, () => ({ x: 4 + Math.random() * (w - 8), y: -Math.random() * 7, r: Math.random() * 3.1, c: Math.floor(Math.random() * 5) }));
    flakes = Array.from({ length: Math.min(16, Math.ceil(w / 26)) }, () => flake(Math.random() * HEAD));
    if (still) paint(false);
  };

  const strip = (x: number, y: number, rot: number, c: number, size: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.fillStyle = CONFETTI[c];
    g.fillRect(-size, -size / 2, size * 2, size);
    g.restore();
  };
  const dot = (x: number, y: number, r: number) => { g.fillStyle = "#ffffff"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };

  const paint = (move: boolean) => {
    g.clearRect(0, 0, w, HEAD + FOOT);
    if (!still) {
      for (const f of flakes) {
        if (move) { f.y += f.v * (xmas ? 1 : 1.4); f.p += 0.03; f.x += Math.sin(f.p) * 0.4; f.a += 0.06; }
        const i = Math.max(0, Math.min(pile.length - 1, Math.floor(f.x / STEP)));
        if (f.y >= HEAD - (xmas ? pile[i] : 3)) {
          if (xmas) {
            for (let d = -3; d <= 3; d++) {
              const j = i + d;
              if (j > 0 && j < pile.length - 1) pile[j] = Math.min(MAX_PILE * edge(j), pile[j] + f.r * 0.2 * (1 - Math.abs(d) / 4));
            }
          } else if (stuck.length < w / 5) stuck.push({ x: f.x, y: -Math.random() * 8, r: f.a, c: f.c });
          Object.assign(f, flake());
          continue;
        }
        // Flakes fade in: they come from the page's own snowfall, not a line.
        g.globalAlpha = 0.85 * Math.min(1, Math.max(0, f.y / 40));
        if (xmas) dot(f.x, f.y, f.r); else strip(f.x, f.y, f.a, f.c, f.r * 1.5);
      }
      g.globalAlpha = 1;
    }
    if (xmas) {
      if (Math.max(...pile) > 1.2) {
        g.beginPath();
        g.moveTo(3, HEAD + 4);
        for (let i = 0; i < pile.length - 1; i++) {
          const x = i * STEP;
          g.quadraticCurveTo(x, HEAD - pile[i], x + STEP / 2, HEAD - (pile[i] + pile[i + 1]) / 2);
        }
        g.lineTo(w - 3, HEAD + 4);
        g.closePath();
        const grad = g.createLinearGradient(0, HEAD - MAX_PILE, 0, HEAD + 5);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(1, "#bcd6ea");
        g.fillStyle = grad;
        g.fill();
      }
    } else for (const p of stuck) strip(p.x, HEAD + p.y - 1, p.r, p.c, 4);
    puffs = puffs.filter((p) => p.life > 0);
    for (const p of puffs) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.3; p.life -= 0.035;
      g.globalAlpha = Math.max(0, p.life);
      if (xmas) dot(p.x, p.y, p.r); else strip(p.x, p.y, p.x * 0.1, p.c, p.r * 1.5);
    }
    g.globalAlpha = 1;
  };

  const poof = (x: number, n: number) => {
    for (let i = 0; i < n && puffs.length < 160; i++) {
      puffs.push({ x: x + Math.random() * 14 - 7, y: HEAD - Math.random() * 8, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 4.5, r: 1.2 + Math.random() * 2.4, life: 1, c: Math.floor(Math.random() * 5), a: 0 });
    }
  };
  const sweep = (x: number, reach: number) => {
    if (xmas) {
      for (let i = 0; i < pile.length; i++) {
        if (Math.abs(i * STEP - x) < reach && pile[i] > 1) { pile[i] *= 0.12; if (i % 2 === 0) poof(i * STEP, 2); }
      }
    } else stuck = stuck.filter((p) => { if (Math.abs(p.x - x) >= reach) return true; poof(p.x, 1); return false; });
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const r = host.getBoundingClientRect();
    if (e.clientX > r.left - 12 && e.clientX < r.right + 12 && e.clientY > r.top - 30 && e.clientY < r.top + 14) sweep(e.clientX - r.left, 22);
  };
  const onDown = () => {
    sweep(w / 2, w);
    host.animate(
      [{ transform: "none" }, { transform: "translateX(-6px) rotate(-.5deg)" }, { transform: "translateX(6px) rotate(.5deg)" }, { transform: "translateX(-4px)" }, { transform: "none" }],
      { duration: 420, easing: "ease-in-out" },
    );
  };

  // ~30 frames a second is plenty for snow, and half the battery.
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (now - last < 30) return;
    last = now;
    paint(true);
  };
  const run = (on: boolean) => {
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", onMove);
    host.removeEventListener("pointerdown", onDown);
    if (!on || still) return;
    window.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerdown", onDown, { passive: true });
    raf = requestAnimationFrame(loop);
  };

  const ro = new ResizeObserver(resize);
  ro.observe(host);
  const io = new IntersectionObserver((entries) => run(entries[entries.length - 1].isIntersecting), { rootMargin: "40px" });
  io.observe(canvas);
  resize();
  return () => { run(false); ro.disconnect(); io.disconnect(); };
}

export function SettledSnow() {
  const season = useHolidayTheme();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!season || !canvas || !host) return;
    return start(canvas, host, season);
  }, [season]);
  if (!season) return null;
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute left-0 z-[3] w-full"
      style={{ top: -HEAD, height: HEAD + FOOT }}
    />
  );
}
