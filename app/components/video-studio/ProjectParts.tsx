"use client";
import { useState } from "react";
import { StageEmpty } from "@/app/components/tools/ToolWorkspace";
import { ConfirmDialog } from "@/app/components/ui/ConfirmDialog";
import { trackFunnel } from "@/app/components/billing/trackFunnel";
import { downloadFile } from "@/lib/download-file";
import type { ProjectView } from "@/lib/video-studio/projects";
import { cardButton } from "./ClipCard";
import type { ProjectItem } from "./useProjectActions";

// Parts shared by the Long video and News pages.

export function ProjectList({ list, failed, label, failedTitle, empty, disabled, onOpen, onRemove, onRetry }: {
  list: ProjectItem[] | null;
  failed: boolean;
  label: string;
  failedTitle: string;
  empty: React.ReactNode;
  disabled: boolean;
  onOpen: (id: string) => void;
  onRemove: (id: string) => Promise<void>;
  onRetry: () => void;
}) {
  const [removing, setRemoving] = useState<ProjectItem | null>(null);
  if (failed) return <StageEmpty icon="editor" title={failedTitle}><button type="button" className={cardButton} onClick={onRetry}>Try again</button></StageEmpty>;
  if (!list?.length) return empty;
  return (
    <>
      <ul className="flex flex-col gap-2" aria-label={label}>
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-xl border border-line bg-surface-1 p-2">
            <button type="button" disabled={disabled} onClick={() => onOpen(p.id)} className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
              <span className="block truncate text-[13.5px] font-semibold text-fg">{p.title}</span>
              <span className="block text-[12px] text-fg-subtle">{p.targetSeconds} seconds · {new Date(p.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}{p.status === "done" ? " · Finished" : ""}</span>
            </button>
            <button type="button" className={cardButton} onClick={() => setRemoving(p)} aria-label={`Remove ${p.title}`}>Remove</button>
          </li>
        ))}
      </ul>
      <ConfirmDialog open={!!removing} title="Remove this video?" message="Its clips and the finished video stay in your Assets." confirmLabel="Remove" danger onConfirm={async () => { await onRemove(removing!.id); setRemoving(null); }} onClose={() => setRemoving(null)} />
    </>
  );
}

export function FinishedVideo({ project, editorLabel, working, onOpenIn, captions = true, children }: {
  project: ProjectView;
  editorLabel: string;
  working: boolean;
  onOpenIn: (where: "captions" | "editor") => void;
  /** News videos already have them. */
  captions?: boolean;
  children?: React.ReactNode;
}) {
  const result = project.result!;
  const [w, h] = project.settings.aspect.split(":").map(Number);
  return (
    <section aria-label="Finished video" className="flex flex-col items-center gap-3 rounded-xl border border-primary/40 bg-surface-1 p-4">
      <video key={`${project.id}-${result.assetId}`} src={result.url} controls playsInline preload="metadata" aria-label={`Finished video: ${project.title}`} className="max-h-[60vh] w-auto max-w-full rounded-lg bg-black" style={{ aspectRatio: `${w} / ${h}` }} />
      <div className="flex flex-wrap justify-center gap-1.5">
        <button type="button" className={cardButton} onClick={() => { trackFunnel({ type: "video_studio", action: "used", mode: project.type === "news" ? "news" : "long", detail: "download" }); downloadFile(result.url, `clipiro-video-${project.id.slice(-6)}.mp4`); }}>Download</button>
        {captions && result.assetId && <button type="button" className={cardButton} disabled={working} onClick={() => onOpenIn("captions")}>Add captions</button>}
        {result.assetId && <button type="button" className={cardButton} disabled={working} onClick={() => onOpenIn("editor")}>{editorLabel}</button>}
        {children}
      </div>
      {!result.assetId && <p className="text-[12px] text-warning">Your storage is full, so this video isn&apos;t in Assets. Download it here.</p>}
    </section>
  );
}

export function Note({ text, button, onClick }: { text: string; button: string; onClick: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-[12.5px] text-fg">
      <p className="w-full">{text}</p>
      <button type="button" className={cardButton} onClick={onClick}>{button}</button>
    </div>
  );
}
