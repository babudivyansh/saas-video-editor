"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { MAX_STYLE_PROMPT } from "@/lib/image-studio/presets";
import type { SlotImage } from "./ImageSlot";

// "Save as my style": a name, a description of the look, and up to three of
// the images already in the panel (a face makes it a character that stays
// the same across images). Saved to the user's account, not the browser.

export interface SavedStyle {
  id: string;
  name: string;
  prompt: string;
  referenceAssetIds: string[];
}

const MAX_IMAGES = 3;

export function SaveStyleModal({ open, onClose, onSaved, initialPrompt, candidates, headers }: {
  open: boolean;
  onClose: () => void;
  onSaved: (s: SavedStyle) => void;
  initialPrompt: string;
  /** Images in the panel the style can keep (face, references). */
  candidates: SlotImage[];
  headers: Record<string, string>;
}) {
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset each time it opens, from what the panel holds now.
  useEffect(() => {
    if (!open) return;
    setName("");
    setPrompt(initialPrompt.slice(0, MAX_STYLE_PROMPT));
    setPicked(candidates.slice(0, MAX_IMAGES).map((c) => c.id));
    setError(null);
    // candidates/initialPrompt are read once per opening on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_IMAGES ? p : [...p, id]));
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/tools/image-generator/styles", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        credentials: "include",
        body: JSON.stringify({ name: name.trim(), prompt: prompt.trim(), referenceAssetIds: picked }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The style wasn't saved.");
      onSaved(data.style as SavedStyle);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The style wasn't saved.");
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13.5px] text-fg outline-none transition placeholder:text-fg-subtle focus:border-primary/60 focus:ring-2 focus:ring-primary/25";

  return (
    <Modal open={open} onClose={onClose} title="Save as my style">
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="text-[13px] text-fg-muted">Reuse this look in one click. Add a face to keep the same person or character in every image.</p>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold text-fg">Name</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="e.g. My channel look" required />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold text-fg">Describe the look</span>
          <textarea className={`${input} resize-none`} rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={MAX_STYLE_PROMPT}
                    placeholder="e.g. warm orange and teal colours, soft studio light, clean background" />
          <span className="text-[11.5px] text-fg-subtle tabular-nums">{prompt.length} / {MAX_STYLE_PROMPT}</span>
        </label>
        {candidates.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-[12px] font-semibold text-fg">Images to keep (up to {MAX_IMAGES})</legend>
            <div className="flex flex-wrap gap-2">
              {candidates.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <button key={c.id} type="button" aria-pressed={on} onClick={() => toggle(c.id)} aria-label={`${on ? "Don't keep" : "Keep"} ${c.name}`}
                          className={`relative h-16 w-16 overflow-hidden rounded-xl border-2 ${on ? "border-primary" : "border-line opacity-60"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.url} alt="" className="h-full w-full object-cover" />
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        {error && <p role="alert" className="text-[12.5px] text-error">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving} disabled={!name.trim() || (!prompt.trim() && picked.length === 0)}>Save style</Button>
        </div>
      </form>
    </Modal>
  );
}
