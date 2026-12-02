"use client";

// Waveform drawn under an audio clip (editor Phase 2). The file is decoded
// once in the browser (Web Audio) and reduced to PEAKS_PER_SECOND peaks,
// cached per URL for the session, so trimming, zooming and splitting only
// redraw. Files larger than MAX_BYTES are skipped (decoding holds the whole
// PCM in memory); the clip then shows as a plain block, as before.

import React, { useEffect, useRef, useState } from "react";

const PEAKS_PER_SECOND = 50;
const MAX_BYTES = 60 * 1024 * 1024;

type Peaks = { data: Float32Array; seconds: number };
const cache = new Map<string, Promise<Peaks | null>>();

async function decodePeaks(url: string): Promise<Peaks | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return null;
    const Ctx = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!Ctx) return null;
    // Decoding needs a context; an offline one plays nothing and needs no gesture.
    const ctx = new Ctx(1, 1, 44100);
    const audio = await ctx.decodeAudioData(buf);
    const channel = audio.getChannelData(0);
    const n = Math.max(1, Math.ceil(audio.duration * PEAKS_PER_SECOND));
    const step = channel.length / n;
    const data = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let peak = 0;
      const from = Math.floor(i * step);
      const to = Math.min(channel.length, Math.floor((i + 1) * step));
      // Sampling every 8th sample is plenty for a drawn peak.
      for (let j = from; j < to; j += 8) {
        const v = Math.abs(channel[j]!);
        if (v > peak) peak = v;
      }
      data[i] = peak;
    }
    return { data, seconds: audio.duration };
  } catch {
    return null;
  }
}

export function loadPeaks(url: string): Promise<Peaks | null> {
  let p = cache.get(url);
  if (!p) {
    p = decodePeaks(url);
    cache.set(url, p);
  }
  return p;
}

export default function AudioWaveform({
  url,
  srcIn,
  duration,
  speed = 1,
  widthPx,
}: {
  url: string;
  srcIn: number;
  duration: number;
  speed?: number;
  widthPx: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Peaks | null>(null);

  useEffect(() => {
    let alive = true;
    loadPeaks(url).then((p) => alive && setPeaks(p));
    return () => {
      alive = false;
    };
  }, [url]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(widthPx));
    const h = canvas.clientHeight || 28;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    // Round 2 (R5): a bright waveform on the dark audio clip.
    ctx.fillStyle = "rgba(110, 231, 183, 0.85)";
    const mid = h / 2;
    for (let x = 0; x < w; x++) {
      const t = srcIn + (x / w) * duration * speed;
      const i = Math.floor(t * PEAKS_PER_SECOND);
      if (i < 0 || i >= peaks.data.length) continue;
      const amp = Math.min(1, peaks.data[i]! * 1.4) * (mid - 1);
      ctx.fillRect(x, mid - amp, 1, Math.max(1, amp * 2));
    }
  }, [peaks, srcIn, duration, speed, widthPx]);

  if (!peaks) return null;
  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-x-0 inset-y-1 h-[calc(100%-8px)] w-full" />;
}
