"use client";

// The AI editor's chat box inside the editor (PRD: "a chat box in the editor
// for revisions"). Shown only on an Auto Edit project: the request goes to
// the same revision endpoint as the result page ("more zooms", "cut the part
// about pricing"), which re-runs the edit; the user lands on the Auto Edit
// page to watch it. It replaces manual changes made here, so the box says so.

import * as React from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { clientAuthToken } from "@/lib/client-session";

import { useEditorStore } from "../store/editorStore";

const MAX_CHARS = 400;
/** A revision costs what a quick tweak does (lib/auto-edit/billing.ts AUTO_EDIT_TWEAK_CREDITS; server-only module). */
const AUTO_EDIT_TWEAK_CREDITS = 2;

export function AskAiEditor() {
  const projectId = useEditorStore((s) => s.projectId);
  const router = useRouter();
  const [isAutoEdit, setIsAutoEdit] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!projectId) return;
    let alive = true;
    void fetch(`/api/projects/${projectId}`, { headers: { Authorization: `Bearer ${clientAuthToken()}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { project?: { subtitlesStyle?: { autoEdit?: unknown } | null } } | null) => {
        if (alive) setIsAutoEdit(Boolean(d?.project?.subtitlesStyle?.autoEdit));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [projectId]);

  if (!isAutoEdit || !projectId) return null;

  async function submit() {
    if (!message.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/auto-edit/revise", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${clientAuthToken()}` },
        body: JSON.stringify({ projectId, message: message.trim() }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(typeof b.error === "string" ? b.error : "The AI couldn't change this edit.");
        return;
      }
      router.push(`/dashboard/auto-edit?project=${encodeURIComponent(projectId!)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Ask the AI editor to change this Autopilot edit"
        className="editor-focus hidden h-8 items-center gap-1.5 rounded-editor-sm px-2.5 text-[13px] font-semibold text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text md:inline-flex"
      >
        <Sparkles className="h-4 w-4 text-editor-accent" aria-hidden="true" />
        Ask AI editor
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Ask the AI editor">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Say what to change and the AI re-edits the video (&ldquo;more zooms&rdquo;, &ldquo;cut the part about pricing&rdquo;, &ldquo;calmer music&rdquo;). It replaces changes you made here in the editor.
          </p>
          <label htmlFor="ask-ai-editor" className="sr-only">What should change?</label>
          <textarea
            id="ask-ai-editor"
            value={message}
            maxLength={MAX_CHARS}
            rows={3}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="What should change?"
            className="w-full resize-y rounded-xl border border-line-strong bg-surface-2 px-3.5 py-2 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
          />
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" disabled={busy || !message.trim()} onClick={() => void submit()}>{busy ? "Sending…" : `Re-edit (${AUTO_EDIT_TWEAK_CREDITS} credits)`}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
