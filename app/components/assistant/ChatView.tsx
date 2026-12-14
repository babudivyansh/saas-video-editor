"use client";

// Clipiro AI's chat, on its own page and in the overlay (AssistantContext).
// The conversation itself lives in useAssistantChat; this draws it.

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { REPORT_REASONS, type AssistantAbout, type ReportReason } from "@clipiro/shared";
import { Button } from "@/app/components/ui/Button";
import { ConfirmDialog } from "@/app/components/ui/ConfirmDialog";
import { Modal } from "@/app/components/ui/Modal";
import { ToastProvider, useToast } from "@/app/components/ui/Toast";
import { useOpenPlans } from "@/app/components/billing/BillingOverlayContext";
import { withoutNotes } from "@/lib/assistant/notes";
import { usePlanSummary } from "@/app/components/usePlanSummary";
import { IcSpark } from "./AskAssistant";
import { useAssistant } from "./AssistantContext";
import { CardView, useCopy } from "./cards";
import type { ChatMessage, LiveReply } from "./useAssistantChat";

const MAX = 2000;

export function ChatView({ inOverlay = false }: { inOverlay?: boolean }) {
  return (
    <ToastProvider>
      <Chat inOverlay={inOverlay} />
    </ToastProvider>
  );
}

function Chat({ inOverlay }: { inOverlay: boolean }) {
  const t = useTranslations("Assistant");
  const { showToast } = useToast();
  const assistant = useAssistant();
  const [draft, setDraft] = useState("");
  const [clearing, setClearing] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const chat = assistant?.chat;
  const refresh = chat?.refresh;

  useEffect(() => void refresh?.(), [refresh]);

  // The dialog puts focus on its Close button as it opens; this is a chat, so
  // the message box is where typing should go. Not on touch, where it would
  // throw the keyboard over the conversation.
  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const id = setTimeout(() => input.current?.focus(), 60);
    return () => clearTimeout(id);
  }, []);

  // Follow the reply down, unless they've scrolled up to read.
  const messages = chat?.messages;
  const live = chat?.live;
  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, live]);

  // Grows with the message, up to a third of the screen.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  if (!assistant || !chat) return null;
  const busy = chat.live !== null;
  const empty = chat.messages.length === 0 && !busy;
  const about = inOverlay ? assistant.about : undefined;

  const send = (text: string, retry?: ChatMessage) => {
    if (busy || !text.trim()) return;
    pinned.current = true;
    if (!retry) setDraft("");
    void chat.send(text, retry ? retry.about : about, retry?.id);
  };

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <header className={`mx-auto flex w-full max-w-3xl flex-shrink-0 items-center justify-between gap-3 px-4 pb-3 ${inOverlay ? "-mt-9 pr-16 lg:pr-4" : "pt-5"}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary text-on-primary"><IcSpark /></span>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-fg">Clipiro AI</h1>
            <p className="truncate text-xs text-fg-muted">{chat.remaining !== null && chat.load === "ready" ? t("messagesLeft", { count: chat.remaining }) : t("subtitle")}</p>
          </div>
        </div>
        {chat.messages.length > 0 && <Button type="button" variant="secondary" size="sm" onClick={() => setClearing(true)}>{t("newChat")}</Button>}
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        // Scrollable by keyboard even when nothing in it takes focus.
        tabIndex={0}
        role="region"
        aria-label={t("conversation")}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5 px-4 py-4">
          {empty && (chat.load === "idle" || chat.load === "loading") && (
            <div className="space-y-3" aria-hidden="true">
              <div className="ml-auto h-11 w-1/2 animate-pulse rounded-2xl bg-surface-2" />
              <div className="h-24 w-3/4 animate-pulse rounded-2xl bg-surface-2" />
            </div>
          )}
          {chat.load === "failed" && <Notice text={t("loadFailed")} action={{ label: t("tryAgain"), onClick: () => void chat.refresh() }} />}
          {chat.load === "unavailable" && <Notice text={t("unavailable")} />}
          {empty && chat.load === "ready" && (
            <div className="my-auto text-center">
              <h2 className="text-2xl font-bold tracking-tight text-fg">{t("emptyTitle")}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-fg-muted">{t("emptyBody")}</p>
              <ul className="mx-auto mt-6 grid max-w-2xl gap-2 sm:grid-cols-2">
                {(["suggestHooks", "suggestShorts", "suggestTime", "suggestBalance"] as const).map((key) => (
                  <li key={key}>
                    <button type="button" onClick={() => send(t(key))} className="min-h-12 w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-left text-sm text-fg outline-none transition-colors hover:border-primary/40 hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-primary/70">
                      {t(key)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {chat.messages.map((m) =>
            m.role === "user" ? <Question key={m.id} m={m} onRetry={() => send(m.text, m)} /> : <Answer key={m.id} m={m} onReport={m.local ? undefined : () => setReporting(m.id)} />,
          )}
          {chat.live && <Writing live={chat.live} />}
        </div>
      </div>
      {/* Screen readers hear a finished reply once, not every word as it lands. */}
      <p className="sr-only" aria-live="polite">{chat.announce}</p>

      {chat.load !== "unavailable" && (
        <form
          className="mx-auto w-full max-w-3xl flex-shrink-0 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          {about && <AboutChip about={about} onRemove={assistant.clearAbout} />}
          <div className="flex items-end gap-2 rounded-3xl border border-line bg-surface-2 p-2 transition-colors focus-within:border-primary/50">
            <textarea
              ref={input}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                // Not while an input method is composing (Hindi, Japanese…): Enter picks the word.
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                send(draft);
              }}
              rows={1}
              maxLength={MAX}
              aria-label={t("inputLabel")}
              placeholder={t("placeholder")}
              // 16px: iOS zooms the page into anything smaller.
              className="max-h-[33dvh] min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-base text-fg outline-none placeholder:text-fg-subtle"
            />
            {busy ? (
              <button type="button" onClick={chat.stop} aria-label={t("stop")} title={t("stop")} className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-line bg-surface-3 text-fg outline-none hover:border-fg/20 focus-visible:ring-2 focus-visible:ring-primary/70">
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
              </button>
            ) : (
              <button type="submit" disabled={!draft.trim()} aria-label={t("send")} title={t("send")} className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-primary text-on-primary outline-none hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary/70 disabled:opacity-40">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
              </button>
            )}
          </div>
          <p className="mt-2 text-center text-[11px] text-fg-subtle">{t("disclaimer")}</p>
        </form>
      )}

      <ConfirmDialog
        open={clearing}
        title={t("newChatTitle")}
        message={t("newChatBody")}
        confirmLabel={t("newChat")}
        onConfirm={async () => {
          if (!(await chat.clear())) showToast(t("clearFailed"), "error");
        }}
        onClose={() => setClearing(false)}
      />
      <ReportDialog id={reporting} onClose={() => setReporting(null)} />
    </div>
  );
}

function Notice({ text, action }: { text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div role="alert" className="my-auto flex flex-col items-center gap-3 py-8 text-center">
      <p className="text-sm text-fg-muted">{text}</p>
      {action && <Button type="button" variant="secondary" size="sm" onClick={action.onClick}>{action.label}</Button>}
    </div>
  );
}

const ABOUT_KEY = { project: "aboutProject", clip: "aboutClip", asset: "aboutAsset" } as const;

function AboutChip({ about, onRemove }: { about: AssistantAbout; onRemove: () => void }) {
  const t = useTranslations("Assistant");
  return (
    <span className="mb-2 inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 py-1 pl-3 pr-1 text-xs text-fg-muted">
      {t(ABOUT_KEY[about.kind])}
      <button type="button" onClick={onRemove} aria-label={t("removeAbout")} className="flex h-6 w-6 items-center justify-center rounded-full outline-none hover:bg-surface-3 hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/70">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-3 w-3" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
      </button>
    </span>
  );
}

function Question({ m, onRetry }: { m: ChatMessage; onRetry: () => void }) {
  const t = useTranslations("Assistant");
  const { hasActivePlan } = usePlanSummary();
  const assistant = useAssistant();
  const openPlans = useOpenPlans("other");
  const link = "font-semibold text-primary outline-none hover:underline focus-visible:underline";
  return (
    <div className={`flex max-w-[85%] flex-col items-end gap-1.5 self-end ${m.status === "sending" ? "opacity-70" : ""}`}>
      <p className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-surface-3 px-4 py-2.5 text-sm leading-relaxed text-fg">{m.text}</p>
      {m.status === "failed" && (
        <div role="alert" className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs">
          <span className="text-error">{m.failure ?? t("notSent")}</span>
          {m.code === "assistant_limit" ? (
            // Trying again can't help; a plan with more messages can.
            !hasActivePlan && <button type="button" onClick={() => { assistant?.close(); openPlans(); }} className={link}>{t("seePlans")}</button>
          ) : (
            <button type="button" onClick={onRetry} className={link}>{t("tryAgain")}</button>
          )}
        </div>
      )}
    </div>
  );
}

/** **bold** and nothing more: links come only as cards, never from the model's text. */
function Rich({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">
      {withoutNotes(text).split("**").map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part))}
    </p>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary"><IcSpark className="h-3.5 w-3.5" /></span>
      <div className="min-w-0 flex-1 space-y-3">{children}</div>
    </div>
  );
}

function Answer({ m, onReport }: { m: ChatMessage; onReport?: () => void }) {
  const t = useTranslations("Assistant");
  const locale = useLocale();
  const copy = useCopy();
  const tool = "rounded-md px-1.5 py-1 text-xs text-fg-subtle outline-none hover:bg-surface-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/70";
  return (
    <Row>
      {m.text && <Rich text={m.text} />}
      {m.cards?.map((c, i) => <CardView key={i} card={c} />)}
      <div className="-ml-1.5 flex items-center gap-1">
        {m.text && <button type="button" onClick={() => copy(m.text.replaceAll("**", ""))} className={tool}>{t("copy")}</button>}
        {onReport && <button type="button" onClick={onReport} className={tool}>{t("report")}</button>}
        <time dateTime={m.createdAt} className="px-1.5 text-xs text-fg-subtle">
          {new Date(m.createdAt).toLocaleString(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
        </time>
      </div>
    </Row>
  );
}

function Writing({ live }: { live: LiveReply }) {
  const t = useTranslations("Assistant");
  const waiting = live.status ?? (live.text || live.cards.length ? null : t("thinking"));
  return (
    <Row>
      {live.text && <Rich text={live.text} />}
      {live.cards.map((c, i) => <CardView key={i} card={c} />)}
      {waiting && <p className="animate-pulse py-0.5 text-sm text-fg-muted motion-reduce:animate-none">{waiting}</p>}
    </Row>
  );
}

const REASON_KEY = { sexual: "reasonSexual", real_person: "reasonPerson", hateful: "reasonHateful", copyright: "reasonCopyright", other: "reasonOther" } as const satisfies Record<ReportReason, string>;

function ReportDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useTranslations("Assistant");
  const { showToast } = useToast();
  const noteId = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const close = () => {
    setReason(null);
    setNote("");
    onClose();
  };
  const submit = async () => {
    if (!id || !reason) return;
    setSending(true);
    try {
      const res = await fetch("/api/assistant/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetId: id, reason, ...(note.trim() ? { note } : {}) }),
      });
      if (!res.ok) throw new Error();
      showToast(t("reportThanks"), "success");
      close();
    } catch {
      showToast(t("reportFailed"), "error");
    } finally {
      setSending(false);
    }
  };
  return (
    <Modal open={id !== null} onClose={close} title={t("reportTitle")} maxWidth="max-w-md">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset className="space-y-1">
          <legend className="mb-2 text-sm text-fg-muted">{t("reportWhy")}</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.value} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm text-fg hover:bg-surface-3">
              <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="accent-primary" />
              {t(REASON_KEY[r.value])}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor={noteId} className="mb-1 block text-xs font-semibold text-fg-muted">{t("reportNote")}</label>
          <textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-base text-fg outline-none focus-visible:border-primary/50" />
        </div>
        <Button type="submit" variant="primary" size="md" disabled={!reason} loading={sending} className="w-full">{t("reportSend")}</Button>
      </form>
    </Modal>
  );
}
