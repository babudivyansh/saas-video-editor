"use client";

// Shades where each platform's own interface covers a vertical video
// (editor Phase 3). Approximate: the apps move their buttons now and then,
// so this marks the usual danger areas rather than exact pixels.

import React from "react";
import type { SafeZone } from "../store/editorStore";

/** Covered fractions of the frame: top bar, bottom caption/CTA area, right button column. */
const ZONES: Record<Exclude<SafeZone, "none">, { label: string; top: number; bottom: number; right: number }> = {
  tiktok: { label: "TikTok", top: 0.14, bottom: 0.2, right: 0.15 },
  reels: { label: "Instagram Reels", top: 0.12, bottom: 0.22, right: 0.14 },
  shorts: { label: "YouTube Shorts", top: 0.1, bottom: 0.18, right: 0.14 },
};

export default function SafeZoneOverlay({ zone }: { zone: Exclude<SafeZone, "none"> }) {
  const z = ZONES[zone];
  const shade = "absolute bg-error/25 border-error/60";
  return (
    <div aria-label={`${z.label} safe zone`} className="pointer-events-none absolute inset-0 z-30">
      <div className={`${shade} inset-x-0 top-0 border-b border-dashed`} style={{ height: `${z.top * 100}%` }} />
      <div className={`${shade} inset-x-0 bottom-0 border-t border-dashed`} style={{ height: `${z.bottom * 100}%` }} />
      <div className={`${shade} right-0 border-l border-dashed`} style={{ top: `${z.top * 100}%`, bottom: `${z.bottom * 100}%`, width: `${z.right * 100}%` }} />
      <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">{z.label} UI</span>
    </div>
  );
}
