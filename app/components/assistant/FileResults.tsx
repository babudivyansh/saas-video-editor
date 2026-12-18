"use client";

// What an AI or free tool made, on its Clipiro AI card: each file shown or
// playable, with Download, Open in editor and (for a video) Use in a post.
// The files are in Assets too; this is only a way to them from the chat.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { AssistantActionView } from "@clipiro/shared";
import { useAssistant } from "./AssistantContext";

type File = NonNullable<AssistantActionView["files"]>[number];

const PILL = "inline-flex min-h-10 items-center rounded-full px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/70 disabled:opacity-50";
const MAIN = `${PILL} bg-primary font-semibold text-on-primary hover:bg-primary-hover`;
const ALT = `${PILL} border border-line bg-surface-3 font-medium text-fg hover:border-fg/20`;

export function FileResults({ files }: { files: File[] }) {
  return (
    <ul className="space-y-3">
      {files.map((f, i) => (
        <li key={f.assetId ?? `${f.name}-${i}`}>
          <FileResult file={f} first={i === 0} />
        </li>
      ))}
    </ul>
  );
}

function FileResult({ file, first }: { file: File; first: boolean }) {
  const t = useTranslations("Assistant.files");
  const assistant = useAssistant();
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A preview that can't load (its address expired, say) is left out, not shown broken: Download still works.
  const [broken, setBroken] = useState(false);
  const show = file.url && !broken ? file.url : null;

  const openInEditor = async () => {
    if (!file.assetId) return;
    setOpening(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/assistant/files/${encodeURIComponent(file.assetId)}/editor`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as { href?: string; error?: string } | null;
      if (res.ok && body?.href) {
        assistant?.close();
        router.push(body.href);
        return;
      }
      setProblem(body?.error ?? t("openFailed"));
    } catch {
      setProblem(t("openFailed"));
    }
    setOpening(false);
  };

  return (
    <div className="space-y-2">
      {show && file.kind === "image" && (
        // A short-lived S3 address: next/image would have to be told every bucket host.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={show} alt={file.name} onError={() => setBroken(true)} className="max-h-80 w-full rounded-xl border border-line bg-surface-3 object-contain" />
      )}
      {show && file.kind === "video" && <video src={show} onError={() => setBroken(true)} controls preload="metadata" aria-label={file.name} className="max-h-80 w-full rounded-xl border border-line bg-black" />}
      {show && file.kind === "audio" && <audio src={show} onError={() => setBroken(true)} controls preload="metadata" aria-label={file.name} className="w-full" />}
      <p className="truncate text-xs text-fg-muted">{file.name}</p>
      <div className="flex flex-wrap gap-2">
        {file.download && (
          <a href={file.download} className={first ? MAIN : ALT}>
            {t("download")}
          </a>
        )}
        {file.assetId && (
          <button type="button" onClick={() => void openInEditor()} disabled={opening} aria-busy={opening} className={ALT}>
            {t("openInEditor")}
          </button>
        )}
        {file.assetId && file.kind === "video" && assistant && (
          <button type="button" onClick={() => void assistant.chat.send(t("postPrompt", { name: file.name }))} className={ALT}>
            {t("useInPost")}
          </button>
        )}
      </div>
      {problem && <p role="alert" className="text-xs text-error">{problem}</p>}
    </div>
  );
}
