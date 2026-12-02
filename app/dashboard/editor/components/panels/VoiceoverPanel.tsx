"use client";

// Audio → Voiceover (editor Phase 6). Write a script, pick a voice, and the
// voiceover lands on the audio track at the playhead. Optionally the words
// come in as caption cues timed to the voice itself (the TTS call returns
// word timings), so no separate transcription is needed.

import React, { useMemo, useState } from "react";
import { Mic2 } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import { useAuth } from "@/app/components/AuthContext";
import { clientAuthToken } from "@/lib/client-session";
import { useVoiceCatalog } from "@/app/components/voices/useVoiceCatalog";
import { TTS_LANGUAGES } from "@/lib/voices/models";
import { voiceoverCredits } from "@/lib/audio-pricing";
import { wordsToCaptionCues, type RawWordTiming } from "@/lib/editor/caption-generation";
import type { VideoClip } from "@/lib/editor/types";
import { registerAsset, type AssetRow } from "./shared/assetData";
import { recordSourceDuration } from "../../store/sourceDurations";
import { Button, FieldRow, SelectField, showPanelToast, Switch } from "../ui";
import { playUiSound } from "../../hooks/useUiSound";

export default function VoiceoverPanel() {
  const { user, refreshUser } = useAuth();
  const catalog = useVoiceCatalog();
  const [script, setScript] = useState("");
  const [voice, setVoice] = useState<string>("");
  const [language, setLanguage] = useState("auto");
  const [withCaptions, setWithCaptions] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const voices = useMemo(() => catalog.voices.slice(0, 120), [catalog.voices]);
  const voiceSlug = voice || voices[0]?.slug || "";
  const credits = voiceoverCredits(script.trim().length || 1, "standard", 1);

  const generate = async () => {
    const text = script.trim();
    if (!text) return setError("Write a script first.");
    if (!voiceSlug) return setError("Choose a voice.");
    setWorking(true);
    setError(null);
    try {
      const res = await fetch("/api/editor/ai/voiceover", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${clientAuthToken()}` },
        body: JSON.stringify({ text, voiceId: voiceSlug, language, idempotencyKey: crypto.randomUUID() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        asset?: AssetRow;
        durationSec?: number;
        words?: RawWordTiming[];
        error?: string;
      };
      if (!res.ok || !data.asset) throw new Error(data.error ?? "Voiceover failed");
      registerAsset(data.asset);
      // The file's own length (the last word can end before the audio does).
      const duration = Math.max(0.2, data.asset.duration ?? data.durationSec ?? 1);
      recordSourceDuration(data.asset.id, duration);
      const s = useEditorStore.getState();
      const at = s.currentTime;
      s.addAudioClip({ type: "audio", id: crypto.randomUUID(), assetId: data.asset.id, timelineStart: at, duration, srcIn: 0, volume: 1 });

      let note = "Voiceover added at the playhead";
      if (withCaptions && data.words?.length) {
        const clash = s.doc.tracks.caption.some((c) => c.timelineStart < at + duration && c.timelineStart + c.duration > at);
        if (clash) {
          note += " (captions skipped: there are captions there already)";
        } else {
          // A stand-in clip at the playhead maps the voice's own timings onto the timeline.
          const span: VideoClip = { type: "video", id: "vo", assetId: data.asset.id, timelineStart: at, duration, srcIn: 0, volume: 1, muted: false };
          useEditorStore.getState().addCaptionClips(wordsToCaptionCues(data.words, span));
          note += " with captions";
        }
      }
      playUiSound("go");
      showPanelToast(note);
      refreshUser();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Voiceover failed");
      refreshUser();
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      <textarea
        value={script}
        onChange={(e) => setScript(e.target.value)}
        rows={6}
        placeholder="Write what the voice should say…"
        aria-label="Voiceover script"
        className="resize-none rounded-editor-md border border-editor-border-strong bg-black/30 p-2.5 text-[12.5px] text-editor-text outline-none placeholder:text-editor-text-faint focus:border-editor-accent"
      />
      <SelectField
        label="Voice"
        value={voices.find((v) => v.slug === voiceSlug)?.label ?? ""}
        options={voices.map((v) => v.label)}
        onChange={(label) => setVoice(voices.find((v) => v.label === label)?.slug ?? "")}
      />
      <SelectField
        label="Language"
        value={TTS_LANGUAGES.find((l) => l.code === language)?.label ?? "Auto-detect"}
        options={TTS_LANGUAGES.map((l) => l.label)}
        onChange={(label) => setLanguage(TTS_LANGUAGES.find((l) => l.label === label)?.code ?? "auto")}
      />
      <FieldRow label="Add captions timed to the voice">
        <Switch checked={withCaptions} label="Add captions timed to the voice" onChange={setWithCaptions} />
      </FieldRow>
      <Button variant="primary" onClick={generate} disabled={working || !script.trim()} className={working ? "editor-thinking" : "editor-press"}>
        <Mic2 className="h-4 w-4" /> {working ? "Generating voice…" : `Generate voiceover · ${credits} credit${credits === 1 ? "" : "s"}`}
      </Button>
      <p className="text-[12px] text-editor-text-faint">
        Same voices and price as the AI Voiceover tool. You have {(user?.credits ?? 0).toLocaleString()} credits.
      </p>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
