"use client";

// Colour scopes under the preview (editor Phase 9): histogram, waveform and
// vectorscope of the GRADED frame, read from the GPU preview's own canvas a
// few times a second (lib/editor/scopes.ts does the counting). Needs the GPU
// preview on: that is where the graded picture exists as pixels.

import React, { useEffect, useRef } from "react";
import { computeScopes, SCOPE_BINS, type Scopes } from "@/lib/editor/scopes";

const W = 128;
const H = 64;

function draw(ctxs: (CanvasRenderingContext2D | null)[], s: Scopes) {
  const [hist, wave, vec] = ctxs;
  if (hist) {
    hist.clearRect(0, 0, W, H);
    const max = Math.max(1, ...s.histogram);
    hist.fillStyle = "rgba(255,255,255,0.75)";
    s.histogram.forEach((v, i) => {
      const h = (v / max) * H;
      hist.fillRect((i / SCOPE_BINS) * W, H - h, W / SCOPE_BINS, h);
    });
  }
  if (wave) {
    wave.clearRect(0, 0, W, H);
    const max = Math.max(1, ...s.waveform);
    for (let c = 0; c < s.waveformCols; c++) {
      for (let b = 0; b < SCOPE_BINS; b++) {
        const v = s.waveform[c * SCOPE_BINS + b]!;
        if (!v) continue;
        wave.fillStyle = `rgba(32,214,138,${Math.min(1, 0.15 + (v / max) * 3).toFixed(2)})`;
        wave.fillRect((c / s.waveformCols) * W, H - ((b + 1) / SCOPE_BINS) * H, W / s.waveformCols, H / SCOPE_BINS);
      }
    }
  }
  if (vec) {
    vec.clearRect(0, 0, H, H);
    vec.strokeStyle = "rgba(255,255,255,0.15)";
    vec.beginPath();
    vec.arc(H / 2, H / 2, H / 2 - 1, 0, Math.PI * 2);
    vec.stroke();
    const max = Math.max(1, ...s.vectorscope);
    for (let i = 0; i < s.vectorscope.length; i++) {
      const v = s.vectorscope[i]!;
      if (!v) continue;
      vec.fillStyle = `rgba(255,255,255,${Math.min(1, 0.2 + (v / max) * 4).toFixed(2)})`;
      vec.fillRect(i % SCOPE_BINS, Math.floor(i / SCOPE_BINS), 1, 1);
    }
  }
}

export default function ScopesPanel({ source }: { source: () => HTMLCanvasElement | null | undefined }) {
  const histRef = useRef<HTMLCanvasElement>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const vecRef = useRef<HTMLCanvasElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const sample = document.createElement("canvas");
    sample.width = 96;
    sample.height = 96;
    const sctx = sample.getContext("2d", { willReadFrequently: true });
    const ctxs = [histRef, waveRef, vecRef].map((r) => r.current?.getContext("2d") ?? null);
    const id = setInterval(() => {
      const src = source();
      if (!sctx || !src || src.style.visibility === "hidden") {
        if (statusRef.current) statusRef.current.textContent = "Play or scrub a clip drawn by the GPU preview to see its scopes.";
        return;
      }
      try {
        sample.height = Math.max(8, Math.round((96 * src.height) / Math.max(1, src.width)));
        sctx.drawImage(src, 0, 0, sample.width, sample.height);
        const img = sctx.getImageData(0, 0, sample.width, sample.height);
        draw(ctxs, computeScopes(img.data, sample.width, sample.height));
        if (statusRef.current) statusRef.current.textContent = "";
      } catch {
        if (statusRef.current) statusRef.current.textContent = "This frame can't be read (the file doesn't allow it).";
      }
    }, 250);
    return () => clearInterval(id);
    // refs are stable; source reads the registry at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex w-full flex-wrap items-end justify-center gap-3 rounded-editor-md border border-editor-border bg-editor-card px-3 py-2" aria-label="Colour scopes">
      <figure className="flex flex-col items-center gap-0.5">
        <canvas ref={histRef} width={W} height={H} className="rounded-[3px] bg-black/60" />
        <figcaption className="text-[10px] text-editor-text-faint">Histogram</figcaption>
      </figure>
      <figure className="flex flex-col items-center gap-0.5">
        <canvas ref={waveRef} width={W} height={H} className="rounded-[3px] bg-black/60" />
        <figcaption className="text-[10px] text-editor-text-faint">Waveform</figcaption>
      </figure>
      <figure className="flex flex-col items-center gap-0.5">
        <canvas ref={vecRef} width={H} height={H} className="rounded-full bg-black/60" />
        <figcaption className="text-[10px] text-editor-text-faint">Vectorscope</figcaption>
      </figure>
      <p ref={statusRef} className="w-full text-center text-[10.5px] text-editor-text-faint" />
    </div>
  );
}
