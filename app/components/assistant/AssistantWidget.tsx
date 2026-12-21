"use client";

// Clipiro AI as a chat bubble: a round button at the bottom right of every
// dashboard page, and a panel that pops up above it. The page underneath
// stays usable, so this is not a modal. On phones the panel takes the whole
// screen, since there's no room beside it.
//
// No button in the editor (its command bar opens the panel) or on the
// assistant's own page, which already is the chat.

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ASSISTANT_PATH, IcSpark } from "./AskAssistant";

// Only loaded once somebody opens it.
const ChatView = dynamic(() => import("./ChatView").then((m) => m.ChatView), { ssr: false });

export const PANEL_ID = "clipiro-ai-panel";

export function AssistantWidget({ isOpen, onOpen, onClose }: { isOpen: boolean; onOpen: () => void; onClose: () => void }) {
  const t = useTranslations("Assistant");
  const pathname = usePathname();
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const showLauncher = pathname !== ASSISTANT_PATH && !pathname.startsWith("/dashboard/editor");

  // Escape closes it, unless a dialog of its own (report, new chat) is up:
  // that one closes first.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  // Focus back on the button it came from, if focus was in the panel.
  useEffect(() => {
    if (wasOpen.current && !isOpen) {
      const active = document.activeElement;
      if (!active || active === document.body || panel.current?.contains(active)) launcher.current?.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen]);

  return (
    <>
      {isOpen && (
        <div
          ref={panel}
          id={PANEL_ID}
          role="dialog"
          aria-modal="false"
          aria-label="Clipiro AI"
          className="clipiro-ai-pop fixed inset-0 z-[60] flex flex-col overflow-hidden bg-panel sm:inset-auto sm:bottom-24 sm:right-6 sm:h-[min(680px,calc(100dvh-8rem))] sm:w-[400px] sm:rounded-3xl sm:border sm:border-line sm:shadow-2xl sm:shadow-black/50"
        >
          <ChatView variant="popup" />
        </div>
      )}
      {showLauncher && (
        <button
          ref={launcher}
          type="button"
          onClick={isOpen ? onClose : onOpen}
          aria-expanded={isOpen}
          aria-controls={isOpen ? PANEL_ID : undefined}
          aria-label={isOpen ? t("closeChat") : t("openChat")}
          title={isOpen ? t("closeChat") : t("openChat")}
          className={`fixed bottom-6 right-6 z-[60] h-14 w-14 items-center justify-center rounded-2xl border shadow-xl shadow-black/40 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
            isOpen ? "hidden border-line bg-surface-2 text-primary hover:bg-surface-3 sm:flex" : "flex border-primary/40 bg-primary text-on-primary hover:bg-primary-hover"
          }`}
        >
          {isOpen ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" className="h-6 w-6" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          ) : (
            <IcSpark className="h-6 w-6" />
          )}
        </button>
      )}
    </>
  );
}
