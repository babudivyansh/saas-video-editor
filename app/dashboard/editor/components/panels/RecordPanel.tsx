"use client";

// Audio → Record (editor Phase 6). Records from the microphone in the browser
// (MediaRecorder), uploads the take to the user's Assets and puts it on the
// audio track where recording started — narrate over the video as it plays.

import React, { useEffect, useRef, useState } from "react";
import { Circle, Square } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import { clientAuthToken } from "@/lib/client-session";
import { registerAsset, type AssetRow } from "./shared/assetData";
import { recordSourceDuration } from "../../store/sourceDurations";
import { Button, FieldRow, showPanelToast, Switch } from "../ui";
import { playUiSound } from "../../hooks/useUiSound";

/** Wall-clock seconds (module-level so it isn't mistaken for render work). */
const nowSec = () => performance.now() / 1000;

export default function RecordPanel() {
  const [state, setState] = useState<"idle" | "recording" | "uploading">("idle");
  const [seconds, setSeconds] = useState(0);
  const [playAlong, setPlayAlong] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; chunks: Blob[]; startAt: number; started: number; stream: MediaStream } | null>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const id = setInterval(() => setSeconds(rec.current ? nowSec() - rec.current.started : 0), 200);
    return () => clearInterval(id);
  }, [state]);

  // Closing the panel mid-take discards the take and releases the microphone
  // (stopping the tracks ends the recorder, whose onstop must not save it).
  const cancelled = useRef(false);
  useEffect(
    () => () => {
      cancelled.current = true;
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => void finish();
      const s = useEditorStore.getState();
      rec.current = { recorder, chunks, startAt: s.currentTime, started: nowSec(), stream };
      recorder.start(250);
      if (playAlong) s.setPlaying(true);
      setSeconds(0);
      setState("recording");
    } catch {
      setError("Microphone access was blocked. Allow it in the browser's address bar and try again.");
    }
  };

  const stop = () => {
    useEditorStore.getState().setPlaying(false);
    rec.current?.recorder.stop();
    rec.current?.stream.getTracks().forEach((t) => t.stop());
  };

  const finish = async () => {
    const r = rec.current;
    if (!r || cancelled.current) return;
    const duration = nowSec() - r.started;
    setState("uploading");
    try {
      if (duration < 0.3) throw new Error("That take was too short.");
      // Plain audio/webm: the upload policy matches the bare type, not codec parameters.
      const file = new File(r.chunks, `recording-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.webm`, { type: "audio/webm" });
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", headers: { Authorization: `Bearer ${clientAuthToken()}` }, body: form });
      const data = (await res.json().catch(() => ({}))) as { asset?: AssetRow; error?: string };
      if (!res.ok || !data.asset) throw new Error(data.error ?? "Upload failed");
      registerAsset(data.asset);
      recordSourceDuration(data.asset.id, duration);
      useEditorStore.getState().addAudioClip({
        type: "audio", id: crypto.randomUUID(), assetId: data.asset.id, timelineStart: r.startAt, duration, srcIn: 0, volume: 1,
      });
      playUiSound("add");
      showPanelToast("Recording added to the audio track");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the recording");
    } finally {
      rec.current = null;
      setState("idle");
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-col items-center gap-2 rounded-editor-md border border-editor-border bg-editor-card p-4">
        <span className="font-mono text-2xl text-editor-text" aria-live="polite">
          {Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, "0")}
        </span>
        {state === "recording" ? (
          <Button variant="primary" onClick={stop}>
            <Square className="h-4 w-4" /> Stop
          </Button>
        ) : (
          <Button variant="primary" onClick={start} disabled={state === "uploading"}>
            <Circle className="h-4 w-4 fill-current text-error" /> {state === "uploading" ? "Saving…" : "Record"}
          </Button>
        )}
      </div>
      <FieldRow label="Play the video while recording">
        <Switch checked={playAlong} label="Play the video while recording" onChange={setPlayAlong} />
      </FieldRow>
      <p className="text-[11px] text-editor-text-faint">The take starts at the playhead and is saved to your Assets.</p>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
