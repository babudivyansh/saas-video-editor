"use client";

// The sale's own stickers, on top of the Stickers panel while the holiday gift
// calendar runs (23 Dec – 5 Jan). Each is a small vector drawing rasterised to
// a transparent PNG in the browser and uploaded once, then placed like any
// image. The colours are the artwork itself, not editor chrome.

import React, { useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { isCalendarOpen } from "@/lib/holiday-calendar";
import { clientAuthToken } from "@/lib/client-session";
import { useEditorStore } from "../../store/editorStore";
import { playUiSound } from "../../hooks/useUiSound";
import { showPanelToast } from "../ui";
import { registerAsset, type AssetRow } from "./shared/assetData";

/** [path, fill, stroke, stroke width] in a 100 × 100 box. */
type Shape = [d: string, fill: string, stroke?: string, width?: number];
const FLAKE = "M50 6V94M12 28l76 44M88 28L12 72M50 22l-11-10M50 22l11-10M50 78l-11 10M50 78l11 10M26 36l-14 3M26 36l-3-14M74 64l14-3M74 64l3 14M74 36l3-14M74 36l14 3M26 64l-14-3M26 64l-3 14";
const STICKERS: { id: string; name: string; shapes: Shape[] }[] = [
  { id: "gift", name: "Gift", shapes: [["M12 44h76v44a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6Z", "#e0261b"], ["M6 30h88v18H6Z", "#ff5a52"], ["M43 30h14v64H43Z", "#ffd23f"], ["M50 30C28 2 10 18 28 30ZM50 30C72 2 90 18 72 30Z", "#ffd23f"]] },
  { id: "snowflake", name: "Snowflake", shapes: [[FLAKE, "none", "#0b3a5c", 13], [FLAKE, "none", "#e6f7ff", 6]] },
  { id: "tree", name: "Tree", shapes: [["M44 78h12v16H44Z", "#8a5a2b"], ["M50 30L88 80H12Z", "#0f8a55"], ["M50 16L78 56H22Z", "#20b574"], ["M50 0l4 10 11 1-8 7 2 11-9-6-9 6 2-11-8-7 11-1Z", "#ffd23f"], ["M36 50h.1M60 44h.1M30 70h.1M52 66h.1M70 72h.1", "none", "#ff5a52", 9]] },
  { id: "popper", name: "Party popper", shapes: [["M8 94L34 34 68 68Z", "#c8ff55"], ["M20 66l16 16M27 50l24 24", "none", "#ff4dc4", 7], ["M50 40Q52 18 40 8M60 50Q82 46 92 56M56 44L84 16", "none", "#4ea8ff", 6], ["M66 10h.1M92 34h.1M70 34h.1M26 16h.1", "none", "#ff7a45", 11]] },
  { id: "2027", name: "2027", shapes: [["M4 28h92v44H4Z", "#071006", "#c8ff55", 5], ["M13 40h11v10H13v11h12M32 40h11v21H32ZM51 40h11v10H51v11h12M71 40h14l-8 21", "none", "#c8ff55", 5]] },
  { id: "cheers", name: "Clinking glasses", shapes: [["M18 12h26l-4 34q-9 10-18 0Z", "#ffe58a", "#ffffff", 4], ["M56 12h26l-4 34q-9 10-18 0Z", "#ffe58a", "#ffffff", 4], ["M31 52v32M20 86h22M69 52v32M58 86h22", "none", "#ffffff", 5], ["M28 24h.1M34 34h.1M66 22h.1M72 34h.1", "none", "#ffffff", 5]] },
];

const SIZE = 512;
const uploaded = new Map<string, AssetRow>();

async function render(sticker: (typeof STICKERS)[number]): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Canvas unavailable");
  const pad = 0.06;
  g.scale((SIZE / 100) * (1 - pad * 2), (SIZE / 100) * (1 - pad * 2));
  g.translate((100 * pad) / (1 - pad * 2), (100 * pad) / (1 - pad * 2));
  g.lineCap = g.lineJoin = "round";
  for (const [d, fill, stroke, width] of sticker.shapes) {
    const p = new Path2D(d);
    if (fill !== "none") { g.fillStyle = fill; g.fill(p); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width ?? 1; g.stroke(p); }
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("Couldn't draw that sticker");
  return new File([blob], `holiday-${sticker.id}.png`, { type: "image/png" });
}

async function upload(sticker: (typeof STICKERS)[number]): Promise<AssetRow> {
  const hit = uploaded.get(sticker.id);
  if (hit) return hit;
  const form = new FormData();
  form.append("file", await render(sticker));
  const res = await fetch("/api/upload", { method: "POST", headers: { Authorization: `Bearer ${clientAuthToken()}` }, body: form });
  const data = (await res.json().catch(() => ({}))) as { asset?: AssetRow; error?: string };
  if (!res.ok || !data.asset) throw new Error(data.error ?? "Upload failed");
  registerAsset(data.asset);
  uploaded.set(sticker.id, data.asset);
  return data.asset;
}

const never = () => () => {};

export default function HolidayStickers() {
  const live = useSyncExternalStore(never, () => isCalendarOpen(), () => false);
  const addImageClip = useEditorStore((s) => s.addImageClip);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!live) return null;

  const add = async (sticker: (typeof STICKERS)[number]) => {
    setBusy(sticker.id);
    setError(null);
    try {
      const asset = await upload(sticker);
      addImageClip({
        type: "image", id: crypto.randomUUID(), assetId: asset.id, timelineStart: useEditorStore.getState().currentTime,
        duration: 3, x: 0.5, y: 0.5, scalePct: 0.28, opacity: 1,
      });
      playUiSound("pop");
      showPanelToast(`${sticker.name} added at the playhead`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that sticker");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Holiday stickers" className="flex flex-col gap-2">
      <h3 className="px-0.5 text-xs font-semibold text-editor-text">Holiday stickers</h3>
      <div className="grid grid-cols-3 gap-2">
        {STICKERS.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => void add(k)}
            disabled={busy !== null}
            aria-label={`Add ${k.name}`}
            title={k.name}
            className="editor-tile flex aspect-square items-center justify-center rounded-editor-md border border-editor-border bg-editor-card p-3 hover:border-editor-accent/50 disabled:cursor-wait"
          >
            {busy === k.id ? <Loader2 className="h-5 w-5 animate-spin text-editor-accent" /> : (
              <svg viewBox="-4 -4 108 108" className="h-full w-full" aria-hidden="true">
                {k.shapes.map(([d, fill, stroke, width], i) => <path key={i} d={d} fill={fill} stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />)}
              </svg>
            )}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </section>
  );
}
