"use client";

// Something Clipiro AI did, or is asking to do. One card for its whole life:
// waiting for the person, running, done (with Undo), failed, cancelled. The
// server decides what state it's in (lib/assistant/actions.ts); this shows it
// and sends the presses.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { AssistantActionItem, AssistantActionView } from "@clipiro/shared";
import { useAuth } from "@/app/components/AuthContext";
import { useToast } from "@/app/components/ui/Toast";
import { projectHref } from "@/lib/project-links";
import { AssistantLink } from "./AssistantLink";
import { ClipStrip } from "./ClipStrip";
import { FileResults } from "./FileResults";
import { useWhen } from "./useWhen";
import { useAssistant } from "./AssistantContext";
import { PROJECT_CHANGED } from "./events";

const PILL = "inline-flex min-h-10 items-center rounded-full px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/70 disabled:opacity-50";
const MAIN = `${PILL} bg-primary font-semibold text-on-primary hover:bg-primary-hover`;
const DANGER = `${PILL} bg-error font-semibold text-bg hover:brightness-110`;
const ALT = `${PILL} border border-line bg-surface-3 font-medium text-fg hover:border-fg/20`;
const POLL_MS = 4000;
/** These start work rather than change something on the spot. */
const STARTS = new Set(["editorCaptions", "reframeClip", "upscaleClip", "removeClipBackground", "dubEditorClip", "addBroll", "exportProject", "makeClips", "changeClips", "dubClip", "startAutopilot", "reviseAutopilot", "makeImage", "editImage", "expandImage", "upscaleImage", "removeBackground", "swapFace", "makeVoiceover", "enhanceSpeech", "removeVocals", "changeVoice", "removeSubtitles", "cutVideo", "compressVideo", "convertMp3", "balanceAudio", "downloadVideo"]);
/** Settings whose value is a word to translate (action.values.*), when there is one. */
const WORDS = new Set(["mode", "quality", "loudness", "cleanVoice"]);
/** These change a project's timeline (lib/assistant/tools/editor.ts). */
const EDITS = new Set(["editProject", "translateCaptions", "editorCaptions", "reframeClip", "upscaleClip", "removeClipBackground", "dubEditorClip", "addBroll"]);
/** These post rather than start something. */
const POSTS = new Set(["schedulePosts"]);

type Press = "confirm" | "cancel" | "undo";

export function ActionCard({ action }: { action: AssistantActionView }) {
  const t = useTranslations("Assistant");
  const emails = useTranslations("SettingsNotifications.categories");
  const locale = useLocale();
  const assistant = useAssistant();
  const update = assistant?.chat.updateAction;
  const [removed, setRemoved] = useState<string[]>([]);
  const [pressing, setPressing] = useState<Press | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);

  const { id, status } = action;
  const waiting = status === "pending";
  const items = waiting ? action.items.filter((i) => !removed.includes(i.id)) : action.items;
  const done = action.items.filter((i) => i.state === "done").length;
  const n = (v: number) => v.toLocaleString(locale);
  const when = useWhen();
  /** A setting as it reads: times on their clock, states and privacy in their language. */
  const shown = (f: { key: string; value: string }) =>
    f.key === "when" ? (f.value === "now" ? t("action.now") : when(f.value))
    : f.key === "status" ? t(`action.postStatus.${f.value}` as never)
    : f.key === "privacy" ? t(`action.privacy.${f.value}` as never)
    : f.key === "period" ? t(`action.periods.${f.value}` as never)
    : f.key === "expires" ? new Date(`${f.value}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })
    : WORDS.has(f.key) && t.has(`action.values.${f.value}` as never) ? t(`action.values.${f.value}` as never)
    : (f.key === "emailOn" || f.key === "emailOff") && emails.has(`${f.value}.label` as never) ? emails(`${f.value}.label` as never)
    : f.value;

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

  // The language changed (or was put back): the page follows, as Settings' language switcher does.
  const router = useRouter();
  const was = useRef(status);
  useEffect(() => {
    if (was.current === status) return;
    was.current = status;
    if (action.kind !== "changeLanguage" || (status !== "done" && status !== "undone")) return;
    void (async () => {
      const res = await fetch("/api/auth/me").catch(() => null);
      const lang = res?.ok ? ((await res.json()) as { user?: { preferredLanguage?: string } }).user?.preferredLanguage : null;
      if (lang && /^[a-z]{2}$/.test(lang)) document.cookie = `locale=${lang}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
      router.refresh();
    })();
  }, [status, action.kind, router]);

  // A change to a project in the editor (or its Undo): an editor open on it
  // reloads to show it (app/dashboard/editor/hooks/useProjectChanged.ts).
  const editing = useRef(status);
  useEffect(() => {
    if (editing.current === status) return;
    editing.current = status;
    if (!EDITS.has(action.kind) || (status !== "done" && status !== "undone")) return;
    const projectId = action.href?.match(/[?&]projectId=([^&]+)/)?.[1];
    if (projectId) window.dispatchEvent(new CustomEvent(PROJECT_CHANGED, { detail: { projectId: decodeURIComponent(projectId) } }));
  }, [status, action.kind, action.href]);

  // Something that costs has moved on: the balance in the header has too.
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const costs = action.items.some((i) => i.cost?.minutes || i.cost?.credits);
  const now = `${status} ${action.stage ?? ""}`;
  const before = useRef(now);
  useEffect(() => {
    if (before.current === now) return;
    before.current = now;
    if (costs && status !== "pending") void refreshUser();
  }, [now, costs, status, refreshUser]);

  const press = async (what: Press, gapCredits?: number) => {
    setPressing(what);
    setProblem(null);
    try {
      const res = await fetch(`/api/assistant/actions/${id}/${what}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(what === "confirm" ? { items: items.map((i) => i.id), ...(gapCredits ? { gapCredits } : {}), ...(action.consent ? { consent: true } : {}) } : {}),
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
    running: action.stage ? t(`action.stages.${action.stage}`) : t("action.running"),
    done: done < action.items.length ? t("action.partly", { done, total: action.items.length }) : t("action.done"),
    failed: t("action.failed"),
    cancelled: t("action.cancelled"),
    expired: t("action.expired"),
    undone: t("action.undone"),
  };
  const notice = action.notice && { changed: t("action.changed"), undo_failed: t("action.undoFailed"), undo_changed: t("action.undoChanged") }[action.notice];
  const short = waiting && action.short && t(action.short.unit === "minutes" ? "action.shortMinutes" : "action.shortCredits", { need: n(action.short.need), have: n(action.short.have) });

  // Once its clips are on the card, how it was set up no longer matters.
  const result = status === "done" ? action.result : null;
  const files = status === "done" && action.files?.length ? action.files : null;
  const needsTick = waiting && !!action.consent && !consented;
  const gap = waiting && action.short?.gapCredits ? { credits: action.short.gapCredits, minutes: action.short.have } : null;

  return (
    <section aria-label={title} className={`space-y-3 rounded-2xl border bg-surface-2 p-4 ${action.danger && waiting ? "border-error/50" : "border-line"}`}>
      <p className="break-words text-sm font-semibold text-fg">{title}</p>

      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="py-1.5">
            <div className="flex min-h-10 items-center gap-3">
            {status !== "undone" && <StateIcon state={i.state} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-fg">{i.label}</span>
              {i.note && i.state !== "done" ? (
                <span className="block break-words text-xs text-warning">{i.why ?? t(`action.notes.${i.note}`)}</span>
              ) : (
                i.detail && <span className="block truncate text-xs text-fg-muted">{i.detail}</span>
              )}
            </span>
            {i.cost && price(i.cost) && <span className="flex-shrink-0 text-xs tabular-nums text-fg-muted">{price(i.cost)}</span>}
            {waiting && items.length > 1 && (
              <button type="button" onClick={() => setRemoved((r) => [...r, i.id])} disabled={pressing !== null} aria-label={t("action.removeRow", { label: i.label })} className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-fg-subtle outline-none hover:bg-surface-3 hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/70">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            )}
            </div>
            {!result && !files && i.facts && (
              <dl className="flex flex-wrap gap-1.5 pb-1 pt-1.5">
                {i.facts.map((f) => (
                  <div key={f.key} className="flex max-w-full items-center gap-1 rounded-full bg-surface-3 px-2.5 py-1 text-xs">
                    <dt className={f.value ? "flex-shrink-0 text-fg-muted" : `font-medium ${f.key === "manual" ? "text-warning" : "text-success"}`}>{t(`action.facts.${f.key}`)}</dt>
                    {f.value && (
                      <dd className="flex min-w-0 items-center gap-1.5 font-medium text-fg">
                        {f.key === "colour" && <span className="h-3 w-3 flex-shrink-0 rounded-full border border-line" style={{ background: f.value }} aria-hidden="true" />}
                        <span className="truncate">{shown(f)}</span>
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      {result && <ClipStrip projectId={result.projectId} clips={result.clips} />}
      {files && <FileResults files={files} />}
      {waiting && action.consent && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-3 p-3 text-sm text-fg">
          <input type="checkbox" checked={consented} onChange={(e) => setConsented(e.target.checked)} className="mt-0.5 h-4 w-4 flex-shrink-0 cursor-pointer accent-[var(--primary)]" />
          <span>{t("action.consent")}</span>
        </label>
      )}
      {waiting && (total.minutes > 0 || total.credits > 0) && <p className="text-sm font-semibold text-fg">{t("action.total", { amount: price(total) })}</p>}

      {status === "running" && action.progress !== null && (
        <div role="progressbar" aria-valuenow={action.progress} aria-valuemin={0} aria-valuemax={100} aria-label={title} className="h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(3, action.progress)}%` }} />
        </div>
      )}

      <div role="status" className="space-y-1 text-xs text-fg-muted">
        {notice && <p className="text-warning">{notice}</p>}
        {short && <p className="text-warning">{short}</p>}
        <p>{standing[status]}{waiting && action.danger && <> <strong className="font-semibold text-error">{t("action.cantUndo")}</strong></>}{status === "running" && action.stage && <> {t("action.canLeave")}</>}</p>
      </div>
      {problem && <p role="alert" className="text-xs text-error">{problem}</p>}

      <div className="flex flex-wrap gap-2 empty:hidden">
        {waiting && (
          <>
            {gap && (
              <button type="button" onClick={() => void press("confirm", gap.credits)} disabled={pressing !== null} aria-busy={pressing === "confirm"} className={MAIN}>
                {gap.minutes > 0 ? t("action.payGap", { minutes: n(gap.minutes), credits: n(gap.credits) }) : t("action.payCredits", { credits: n(gap.credits) })}
              </button>
            )}
            {short ? (
              <AssistantLink href="/dashboard?billing=1&tab=topup" className={gap ? ALT : MAIN}>{t("topUp")}</AssistantLink>
            ) : (
              <button type="button" onClick={() => void press("confirm")} disabled={pressing !== null || needsTick} aria-busy={pressing === "confirm"} className={action.danger ? DANGER : MAIN}>
                {action.danger ? t("action.delete") : POSTS.has(action.kind) ? t("action.post") : STARTS.has(action.kind) ? t("action.start") : t("action.approve")}
              </button>
            )}
            <button type="button" onClick={() => void press("cancel")} disabled={pressing !== null} className={ALT}>{t("action.cancel")}</button>
            {action.href && <AssistantLink href={action.href} className={ALT}>{t("action.myself")}</AssistantLink>}
          </>
        )}
        {status === "done" && action.kind === "shareLink" && action.href && (
          <button type="button" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}${action.href}`).then(() => showToast(t("copied"), "success"), () => setProblem(t("copyFailed")))} className={MAIN}>{t("stats.copyLink")}</button>
        )}
        {result && <AssistantLink href={projectHref(result.projectId)} className={MAIN}>{t("reviewClips")}</AssistantLink>}
        {((status === "done" && !result && !files) || status === "running") && !action.danger && action.href && <AssistantLink href={action.href} className={ALT}>{t("action.open")}</AssistantLink>}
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
