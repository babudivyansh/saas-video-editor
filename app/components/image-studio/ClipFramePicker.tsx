"use client";
import { useEffect, useState } from "react";
import { Modal } from "@/app/components/ui/Modal";
import { EmptyState } from "@/app/components/ui/EmptyState";

// Thumbnail Studio: pick one of the user's finished clips. Its cover frame is
// sent as a reference, so the thumbnail shows what the video is really about,
// and the result can become that clip's cover in one click. Full screen like
// the Assets picker: the app opens no side drawers.

export interface ClipChoice {
  id: string;
  title: string | null;
  index: number;
  projectTitle: string | null;
  aspectRatio: string | null;
  thumbnailUrl: string | null;
}

export function clipLabel(c: Pick<ClipChoice, "title" | "index">): string {
  return c.title || `Clip ${c.index + 1}`;
}

export function ClipFramePicker({ open, onClose, onSelect, headers }: {
  open: boolean;
  onClose: () => void;
  onSelect: (clip: ClipChoice) => void;
  headers: Record<string, string>;
}) {
  const [clips, setClips] = useState<ClipChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setClips(null);
    setError(null);
    fetch("/api/clips?status=ready&limit=48", { headers, credentials: "include" })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || "Your clips didn't load.");
        if (!cancelled) setClips(data.clips ?? []);
      })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Your clips didn't load."); });
    return () => { cancelled = true; };
    // headers is rebuilt every render; the list only needs loading on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Choose a clip" variant="fullscreen" maxWidth="max-w-5xl">
      <div className="flex flex-col gap-4">
        <p className="text-[13px] text-fg-muted">
          The clip&apos;s cover frame guides the thumbnail, and you can set the result as that clip&apos;s new cover.
        </p>
        {error && <p role="alert" className="text-[13px] text-error">{error}</p>}
        {clips === null && !error ? (
          <p role="status" className="text-[13px] text-fg-subtle">Loading your clips…</p>
        ) : clips && clips.length === 0 ? (
          <EmptyState
            icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2" /><path d="M10 9l4 3-4 3z" /></svg>}
            title="No finished clips yet"
            subtitle="Run AutoClip on a video first, or choose an image from your Assets as the frame instead."
            action={{ label: "Open AutoClip", href: "/dashboard/create/auto-clip" }}
          />
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {(clips ?? []).map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => { onSelect(c); onClose(); }}
                  disabled={!c.thumbnailUrl}
                  className="flex w-full flex-col overflow-hidden rounded-xl border-2 border-line bg-surface-1 text-left transition-colors hover:border-line-strong focus-visible:border-primary focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="relative block aspect-[9/16] w-full bg-surface-2">
                    {c.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.thumbnailUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center p-3 text-center text-[12px] text-fg-subtle">No cover frame yet</span>
                    )}
                  </span>
                  <span className="flex flex-col gap-0.5 p-2.5">
                    <span className="truncate text-[13px] font-semibold text-fg">{clipLabel(c)}</span>
                    <span className="truncate text-[11.5px] text-fg-subtle">{c.projectTitle ?? "Project"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
