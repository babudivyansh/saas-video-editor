"use client";
import { useId, useState } from "react";
import { REPORT_REASONS, type ReportReason } from "@clipiro/shared";
import { Button } from "@/app/components/ui/Button";
import { Modal } from "@/app/components/ui/Modal";

export function ReportClipDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (body: { reason: ReportReason; note?: string }) => Promise<boolean> }) {
  const noteId = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  const close = () => { setReason(null); setNote(""); setState("idle"); onClose(); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason) return;
    setState("sending");
    if (await onSend({ reason, ...(note.trim() ? { note: note.trim() } : {}) })) close();
    else setState("failed");
  }

  return (
    <Modal open={open} onClose={close} title="Report this clip" maxWidth="max-w-md">
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <fieldset className="space-y-1">
          <legend className="mb-2 text-sm text-fg-muted">What&apos;s wrong with it?</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.value} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm text-fg hover:bg-surface-3">
              <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="accent-primary" />
              {r.label}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor={noteId} className="mb-1 block text-xs font-semibold text-fg-muted">Anything else? (optional)</label>
          <textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-base text-fg outline-none focus-visible:border-primary/50" />
        </div>
        {state === "failed" && <p role="alert" className="text-sm text-error">The report wasn&apos;t sent. Try again.</p>}
        <Button type="submit" disabled={!reason} loading={state === "sending"} className="w-full">Send report</Button>
      </form>
    </Modal>
  );
}
