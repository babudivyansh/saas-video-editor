"use client";

// The ways into Clipiro AI: the top bar's button and Home's question box.
// Both draw nothing while it's switched off for this person.

import { useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAssistant } from "./AssistantContext";

export const ASSISTANT_PATH = "/dashboard/assistant";

export function IcSpark({ className = "h-4 w-4" }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" className={`flex-shrink-0 ${className}`} aria-hidden="true"><path d="M12 2.5l2.1 6.2a2 2 0 001.2 1.2l6.2 2.1-6.2 2.1a2 2 0 00-1.2 1.2L12 21.5l-2.1-6.2a2 2 0 00-1.2-1.2L2.5 12l6.2-2.1a2 2 0 001.2-1.2z" /></svg>;
}

/** `compact`: icon only, for the header on phones. */
export function AskAssistantButton({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("Assistant");
  const assistant = useAssistant();
  const pathname = usePathname();
  if (!assistant || pathname === ASSISTANT_PATH) return null;
  return (
    <button
      type="button"
      onClick={() => assistant.open()}
      aria-label={compact ? t("ask") : undefined}
      title={compact ? t("ask") : undefined}
      className={`flex h-10 flex-shrink-0 items-center justify-center gap-2 whitespace-nowrap text-sm font-semibold text-fg outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-primary/70 ${compact ? "w-10 rounded-full bg-primary/15" : "rounded-[10px] border border-line bg-surface-3 px-4 hover:border-fg/20"}`}
    >
      <IcSpark className="h-4 w-4 text-primary" />
      {!compact && t("ask")}
    </button>
  );
}

export function AskAssistantBar() {
  const t = useTranslations("Assistant");
  const assistant = useAssistant();
  const [text, setText] = useState("");
  if (!assistant) return null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        assistant.open({ text });
        setText("");
      }}
      className="flex items-center gap-3 rounded-full border border-line bg-surface-2 py-1.5 pl-5 pr-1.5 transition-colors focus-within:border-primary/50"
    >
      <IcSpark className="h-4 w-4 text-primary" />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={2000}
        aria-label={t("ask")}
        placeholder={t("homePlaceholder")}
        enterKeyHint="send"
        className="h-10 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-subtle"
      />
      <button type="submit" aria-label={t("send")} className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-surface-3 text-fg outline-none hover:bg-primary hover:text-on-primary focus-visible:ring-2 focus-visible:ring-primary/70">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </button>
    </form>
  );
}
