"use client";

// AI actions on an audio clip (editor Phase 6):
//  - Enhance voice: runs the clip's file through the Enhance Speech tool
//    (ElevenLabs voice isolation), then swaps the cleaned file onto the clip
//    as one undo step. The original stays in Assets.
//  - Beat markers: finds the beats in the part of the file the clip uses
//    (decoded in the browser) and drops a marker on each, for cutting to music.

import React, { useState } from "react";
import { Activity, Sparkles } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import { clientAuthToken } from "@/lib/client-session";
import { detectOnsets } from "@/lib/editor/doc-utils";
import type { AudioClip } from "@/lib/editor/types";
import { registerAsset, useAssets, type AssetRow } from "../panels/shared/assetData";
import { loadPeaks } from "../timeline/AudioWaveform";
import { Button, PropertyCard, showPanelToast } from "../ui";

const PEAKS_PER_SECOND = 50;

async function pollJob(path: string, jobId: string): Promise<Record<string, unknown>> {
  for (let i = 0; i < 300; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const res = await fetch(`${path}?jobId=${encodeURIComponent(jobId)}`, { headers: { Authorization: `Bearer ${clientAuthToken()}` } });
    const data = (await res.json().catch(() => ({}))) as { status?: string; error?: string; meta?: Record<string, unknown> };
    if (data.status === "done") return data.meta ?? {};
    if (data.status === "error" || data.status === "cancelled" || !res.ok) throw new Error(data.error ?? "The job failed");
  }
  throw new Error("Timed out waiting for the result");
}

export default function AiAudioCard({ clip }: { clip: AudioClip }) {
  const { assets } = useAssets("audio");
  const asset = assets.find((a) => a.id === clip.assetId);
  const [busy, setBusy] = useState<"enhance" | "beats" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enhance = async () => {
    if (!asset) return setError("This clip's file isn't loaded yet.");
    setBusy("enhance");
    setError(null);
    try {
      const blob = await fetch(asset.url).then((r) => {
        if (!r.ok) throw new Error("Couldn't read the clip's audio");
        return r.blob();
      });
      const form = new FormData();
      form.append("file", new File([blob], asset.name, { type: asset.mimeType || blob.type }));
      form.append("idempotencyKey", crypto.randomUUID());
      const res = await fetch("/api/tools/enhance-speech", { method: "POST", headers: { Authorization: `Bearer ${clientAuthToken()}` }, body: form });
      const data = (await res.json().catch(() => ({}))) as { jobId?: string; error?: string };
      if (!res.ok || !data.jobId) throw new Error(data.error ?? "Enhance voice failed");
      const meta = await pollJob("/api/tools/enhance-speech", data.jobId);
      const assetId = typeof meta.assetId === "string" ? meta.assetId : null;
      if (!assetId) throw new Error("The cleaned audio wasn't saved");
      const row = await fetch(`/api/assets/${assetId}`, { headers: { Authorization: `Bearer ${clientAuthToken()}` } }).then((r) => r.json());
      if (row?.asset) registerAsset(row.asset as AssetRow);
      useEditorStore.getState().updateClip("audio", clip.id, { assetId });
      showPanelToast("Voice enhanced: background noise removed");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enhance voice failed");
    } finally {
      setBusy(null);
    }
  };

  const beats = async () => {
    if (!asset) return setError("This clip's file isn't loaded yet.");
    setBusy("beats");
    setError(null);
    try {
      const peaks = await loadPeaks(asset.url);
      if (!peaks) throw new Error("Couldn't read this audio file");
      const onsets = detectOnsets(peaks.data, PEAKS_PER_SECOND, { from: clip.srcIn, to: clip.srcIn + clip.duration });
      const times = onsets.map((t) => clip.timelineStart + (t - clip.srcIn));
      const added = useEditorStore.getState().addMarkers(times);
      showPanelToast(added ? `${added} beat marker${added === 1 ? "" : "s"} added` : "No clear beats found in this clip");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Beat detection failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <PropertyCard title="AI" collapsible={false}>
      <Button variant="subtle" size="sm" onClick={enhance} disabled={busy !== null} className={busy === "enhance" ? "editor-thinking" : ""}>
        <Sparkles className="h-3.5 w-3.5" /> {busy === "enhance" ? "Enhancing voice…" : "Enhance voice (remove noise)"}
      </Button>
      <Button variant="subtle" size="sm" onClick={beats} disabled={busy !== null}>
        <Activity className="h-3.5 w-3.5" /> {busy === "beats" ? "Finding beats…" : "Add beat markers"}
      </Button>
      <p className="text-[10px] leading-snug text-editor-text-faint">
        Enhance voice uses the Enhance Speech tool and its price (files up to 90 s). Beat markers are free and snap clips to the beat.
      </p>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </PropertyCard>
  );
}
