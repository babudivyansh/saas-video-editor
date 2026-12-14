"use client";

// Something Clipiro AI did, or is asking to do. One card for its whole life:
// waiting for the person, running, done (with Undo), failed, cancelled. The
// server decides what state it's in (lib/assistant/actions.ts); this shows it
// and sends the presses.

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { AssistantActionItem, AssistantActionView } from "@clipiro/shared";
import { AssistantLink } from "./AssistantLink";
import { useAssistant } from "./AssistantContext";

const PILL = "inline-flex min-h-10 items-center rounded-full px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/70 disabled:opacity-50";
const MAIN = `${PILL} bg-primary font-semibold text-on-primary hover:bg-primary-hover`;
const DANGER = `${PILL} bg-error font-semibold text-bg hover:brightness-110`;
const ALT = `${PILL} border border-line bg-surface-3 font-medium text-fg hover:border-fg/20`;
const POLL_MS = 3000;

type Press = "confirm" | "cancel" | "undo";

export function ActionCard({ action }: { action: AssistantActionView }) {
  const t = useTranslations("Assistant");
  const locale = useLocale();
  const assistant = useAssistant();
  const update = assistant?.chat.updateAction;
  const [removed, setRemoved] = useState<string[]>([]);
  const [pressing, setPressing] = useState<Press | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const { id, status } = action;
  const waiting = status === "pending";
  const items = waiting ? action.items.filter((i) => !removed.includes(i.id)) : action.items;
  const done = action.items.filter((i) => i.state === "done").length;
  const n = (v: number) => v.toLocaleString(locale);

  // A background job: look in on it until it ends. Reading the database each
  // time, so a reload or a server restart loses nothing.
  useEffect(() => {
    if (status !== "running" || !update) return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/assistant/actions/${id}`);
        if (!stopped && res.ok) update(((await res.json()) as { action: AssistantActionView }).action);
      } catch {
        /* offline for a moment: the next look will do */
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [id, status, update]);

  const press = async (what: Press) => {
    setPressing(what);
    setProblem(null);
    try {
      const res = await fetch(`/api/assistant/actions/${id}/${what}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(what === "confirm" ? { items: items.map((i) => i.id) } : {}),
      });
      const body = (await res.json().catch(() => null)) as { action?: AssistantActionView; error?: string } | null;
      if (res.ok && body?.action) {
        setRemoved([]);
        update?.(body.action);
      } else setProblem(body?.error ?? t("action.pressFailed"));
    } catch {
      setProblem(t("action.pressFailed"));
    } finally {
      setPressing(null);
    }
  };

  const key = `action.kinds.${action.kind}` as Parameters<typeof t.has>[0];
  const title = t.has(key) ? t(key as Parameters<typeof t>[0], { count: items.length, name: action.name ?? "" }) : action.title;
  const total = items.reduce((s, i) => ({ minutes: s.minutes + (i.cost?.minutes ?? 0), credits: s.credits + (i.cost?.credits ?? 0) }), { minutes: 0, credits: 0 });
  const price = (c: { minutes?: number; credits?: number }) =>
    [c.minutes ? t("action.costMinutes", { amount: n(c.minutes) }) : "", c.credits ? t("action.costCredits", { amount: n(c.credits) }) : ""].filter(Boolean).join(" + ");

  const standing: Record<AssistantActionView["status"], string> = {
    pending: t("action.waiting"),
    running: t("action.running"),
    done: done < action.items.length ? t("action.partly", { done, total: action.items.length }) : t("action.done"),
    failed: t("action.failed"),
    cancelled: t("action.cancelled"),
    expired: t("action.expired"),
    undone: t("action.undone"),
  };
  const notice = action.notice && { changed: t("action.changed"), undo_failed: t("action.undoFailed"), undo_changed: t("action.undoChanged") }[action.notice];
  const short = waiting && action.short && t(action.short.unit === "minutes" ? "action.shortMinutes" : "action.shortCredits", { need: n(action.short.need), have: n(action.short.have) });

  return (
    <section aria-label={title} className={`space-y-3 rounded-2xl border bg-surface-2 p-4 ${action.danger && waiting ? "border-error/50" : "border-line"}`}>
      <p className="break-words text-sm font-semibold text-fg">{title}</p>

      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex min-h-10 items-center gap-3 py-1.5">
            {status !== "undone" && <StateIcon state={i.state} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-fg">{i.label}</span>
              {(i.note || i.detail) && <span className={`block truncate text-xs ${i.note && i.state !== "done" ? "text-warning" : "text-fg-muted"}`}>{i.note && i.state !== "done" ? t(`action.notes.${i.note}`) : i.detail}</span>}
            </span>
            {i.cost && <span className="flex-shrink-0 text-xs tabular-nums text-fg-muted">{price(i.cost)}</span>}
            {waiting && items.length > 1 && (
              <button type="button" onClick={() => setRemoved((r) => [...r, i.id])} disabled={pressing !== null} aria-label={t("action.removeRow", { label: i.label })} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-fg-subtle outline-none hover:bg-surface-3 hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/70">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            )}
          </li>
        ))}
      </ul>
      {(total.minutes > 0 || total.credits > 0) && <p className="text-sm font-semibold text-fg">{t("action.total", { amount: price(total) })}</p>}

      {status === "running" && action.progress !== null && (
        <div role="progressbar" aria-valuenow={action.progress} aria-valuemin={0} aria-valuemax={100} aria-label={title} className="h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(3, action.progress)}%` }} />
        </div>
      )}

      <div role="status" className="space-y-1 text-xs text-fg-muted">
        {notice && <p className="text-warning">{notice}</p>}
        {short && <p className="text-warning">{short}</p>}
        <p>{standing[status]}{waiting && action.danger && <> <strong className="font-semibold text-error">{t("action.cantUndo")}</strong></>}</p>
      </div>
      {problem && <p role="alert" className="text-xs text-error">{problem}</p>}

      <div className="flex flex-wrap gap-2 empty:hidden">
        {waiting && (
          <>
            {short ? (
              <AssistantLink href="/dashboard?billing=1&tab=topup" className={MAIN}>{t("topUp")}</AssistantLink>
            ) : (
              <button type="button" onClick={() => void press("confirm")} disabled={pressing !== null} aria-busy={pressing === "confirm"} className={action.danger ? DANGER : MAIN}>
                {action.danger ? t("action.delete") : t("action.approve")}
              </button>
            )}
            <button type="button" onClick={() => void press("cancel")} disabled={pressing !== null} className={ALT}>{t("action.cancel")}</button>
            {action.href && <AssistantLink href={action.href} className={ALT}>{t("action.myself")}</AssistantLink>}
          </>
        )}
        {status === "done" && !action.danger && action.href && <AssistantLink href={action.href} className={ALT}>{t("action.open")}</AssistantLink>}
        {action.undoable && (
          <button type="button" onClick={() => void press("undo")} disabled={pressing !== null} aria-busy={pressing === "undo"} className={ALT}>{t("action.undo")}</button>
        )}
      </div>
    </section>
  );
}

/** Decorative: the same is said in words beside it and in the line below. */
function StateIcon({ state }: { state: AssistantActionItem["state"] }) {
  if (!state) return null;
  const done = state === "done";
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 flex-shrink-0 ${done ? "text-success" : "text-warning"}`} aria-hidden="true">
      <path d={done ? "M20 6L9 17l-5-5" : "M12 7v6M12 17h.01"} />
    </svg>
  );
}
