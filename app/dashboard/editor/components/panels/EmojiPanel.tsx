"use client";

// Emoji stickers (editor Phase 5). Each emoji is drawn with the system emoji
// font onto a transparent canvas, uploaded once as a PNG asset (cached per
// session) and dropped on the image track at the playhead — the same path
// the Shapes panel uses, so it exports like any image.

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import { clientAuthToken } from "@/lib/client-session";
import { registerAsset, type AssetRow } from "./shared/assetData";
import { playUiSound } from "../../hooks/useUiSound";
import { showPanelToast } from "../ui";
import CategoryChips from "./effects/CategoryChips";

const GROUPS: { label: string; emoji: string[] }[] = [
  { label: "Reactions", emoji: ["😂", "🤣", "😍", "🥹", "😭", "😱", "🤯", "😎", "🤔", "🙄", "😴", "🥳"] },
  { label: "Hands", emoji: ["👍", "👎", "👏", "🙌", "🙏", "👉", "👈", "👆", "👇", "✌️", "🤝", "💪"] },
  { label: "Symbols", emoji: ["🔥", "💯", "✅", "❌", "⚠️", "❗", "❓", "💡", "⭐", "✨", "💥", "❤️"] },
  { label: "Things", emoji: ["🎉", "🎬", "🎵", "📈", "💰", "🏆", "🚀", "⏰", "📌", "🎯", "📸", "🎁"] },
];

const SIZE = 256;
const uploaded = new Map<string, AssetRow>();

async function renderEmojiPng(emoji: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${Math.round(SIZE * 0.82)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  ctx.fillText(emoji, SIZE / 2, SIZE / 2 + SIZE * 0.04);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("Couldn't draw that emoji");
  return new File([blob], `emoji-${[...emoji].map((c) => c.codePointAt(0)!.toString(16)).join("-")}.png`, { type: "image/png" });
}

async function uploadEmoji(emoji: string): Promise<AssetRow> {
  const hit = uploaded.get(emoji);
  if (hit) return hit;
  const form = new FormData();
  form.append("file", await renderEmojiPng(emoji));
  const res = await fetch("/api/upload", { method: "POST", headers: { Authorization: `Bearer ${clientAuthToken()}` }, body: form });
  const data = (await res.json().catch(() => ({}))) as { asset?: AssetRow; error?: string };
  if (!res.ok || !data.asset) throw new Error(data.error ?? "Upload failed");
  registerAsset(data.asset);
  uploaded.set(emoji, data.asset);
  return data.asset;
}

export default function EmojiPanel() {
  const addImageClip = useEditorStore((s) => s.addImageClip);
  const [cat, setCat] = useState("All");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = cat === "All" ? GROUPS.flatMap((g) => g.emoji) : GROUPS.find((g) => g.label === cat)?.emoji ?? [];

  const add = async (emoji: string) => {
    setBusy(emoji);
    setError(null);
    try {
      const asset = await uploadEmoji(emoji);
      addImageClip({
        type: "image",
        id: crypto.randomUUID(),
        assetId: asset.id,
        timelineStart: useEditorStore.getState().currentTime,
        duration: 3,
        x: 0.5,
        y: 0.5,
        scalePct: 0.22,
        opacity: 1,
      });
      playUiSound("pop");
      showPanelToast(`${emoji} added at the playhead`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that emoji");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="editor-stagger flex flex-col gap-3 p-3">
      <CategoryChips labels={GROUPS.map((g) => g.label)} value={cat} onChange={setCat} />
      <div className="grid grid-cols-4 gap-2">
        {shown.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => void add(e)}
            disabled={busy !== null}
            aria-label={`Add ${e}`}
            className="editor-tile flex aspect-square items-center justify-center rounded-editor-md border border-editor-border bg-editor-card text-[28px] hover:border-editor-accent/50 disabled:cursor-wait"
          >
            {busy === e ? <Loader2 className="h-5 w-5 animate-spin text-editor-accent" /> : e}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <p className="px-0.5 text-[10.5px] leading-snug text-editor-text-faint">Emoji go on the image track as stickers: move, resize, rotate and keyframe them like any image.</p>
    </div>
  );
}
