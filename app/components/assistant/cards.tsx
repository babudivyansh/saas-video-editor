"use client";

import { useLocale, useTranslations } from "next-intl";
import type { AssistantCard, AssistantLink as LinkItem } from "@clipiro/shared";
import { saveComposerSeed, type ComposerSeed } from "@/app/dashboard/social-tracker/composerSeed";
import { useToast } from "@/app/components/ui/Toast";
import { clipEditorHref, projectHref } from "@/lib/project-links";
import { ActionCard } from "./ActionCard";
import { AssistantLink } from "./AssistantLink";
import { fmtByUnit } from "@/app/components/charts/format";
import { ClipStrip } from "./ClipStrip";
import { useWhen } from "./useWhen";

type Card<T extends AssistantCard["type"]> = Extract<AssistantCard, { type: T }>;

const MAIN = "inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary outline-none hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary/70";
const ALT = "inline-flex min-h-10 items-center rounded-full border border-line bg-surface-3 px-4 text-sm font-medium text-fg outline-none hover:border-fg/20 focus-visible:ring-2 focus-visible:ring-primary/70";
const BOX = "rounded-2xl border border-line bg-surface-2 p-4 space-y-3";
const COMPOSER = "/dashboard/social-tracker/new";

/** Draws nothing for a card type this page doesn't know (an old tab after a deploy). */
export function CardView({ card }: { card: AssistantCard }) {
  switch (card.type) {
    case "hooks":
      return <HooksCard card={card} />;
    case "caption":
      return <CaptionCard card={card} />;
    case "best_time":
      return <BestTimeCard card={card} />;
    case "autoclip":
      return <AutoClipCard card={card} />;
    case "links":
      return <LinksCard items={card.items} />;
    case "balance":
      return <BalanceCard card={card} />;
    case "action":
      return <ActionCard action={card.action} />;
    case "posts":
      return <PostsCard card={card} />;
    case "stats":
      return <StatsCard card={card} />;
    default:
      return null;
  }
}

function HooksCard({ card }: { card: Card<"hooks"> }) {
  const t = useTranslations("Assistant");
  const top = card.clips[0];
  return (
    <div className={BOX}>
      <p className="text-sm font-semibold text-fg">{card.projectTitle}</p>
      <ClipStrip projectId={card.projectId} clips={card.clips} />
      <div className="flex flex-wrap gap-2">
        <AssistantLink href={projectHref(card.projectId)} className={MAIN}>{t("reviewClips")}</AssistantLink>
        {top && <AssistantLink href={clipEditorHref(card.projectId, top.id)} className={ALT}>{t("changeStyle")}</AssistantLink>}
      </div>
    </div>
  );
}

/** Opens the composer with what the chat worked out. */
function ComposerLink({ seed, clipId, className, children }: { seed: ComposerSeed; clipId?: string | null; className: string; children: React.ReactNode }) {
  // Saved on the way down to the link, so it's there before the page opens.
  return (
    <span onClickCapture={() => saveComposerSeed(seed)}>
      <AssistantLink href={clipId ? `${COMPOSER}?clip=${encodeURIComponent(clipId)}` : COMPOSER} className={className}>{children}</AssistantLink>
    </span>
  );
}

export function useCopy() {
  const t = useTranslations("Assistant");
  const { showToast } = useToast();
  return (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => showToast(t("copied"), "success"),
      () => showToast(t("copyFailed"), "error"),
    );
}

function CaptionCard({ card }: { card: Card<"caption"> }) {
  const t = useTranslations("Assistant");
  const copy = useCopy();
  return (
    <div className={BOX}>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">{card.caption}</p>
      {card.hashtags.length > 0 && <p className="break-words text-sm font-medium text-success">{card.hashtags.join(" ")}</p>}
      <div className="flex flex-wrap gap-2">
        <ComposerLink seed={{ caption: card.caption, hashtags: card.hashtags }} clipId={card.clipId} className={MAIN}>{t("postIt")}</ComposerLink>
        <button type="button" onClick={() => copy([card.caption, card.hashtags.join(" ")].filter(Boolean).join("\n\n"))} className={ALT}>{t("copy")}</button>
      </div>
    </div>
  );
}

const PROVIDER = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" } as const;

function BestTimeCard({ card }: { card: Card<"best_time"> }) {
  const t = useTranslations("Assistant");
  const locale = useLocale();
  const at = new Date(card.at).toLocaleString(locale, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className={BOX}>
      <p className="text-base font-semibold text-fg">{PROVIDER[card.provider]}: {at}</p>
      <p className="text-xs text-fg-muted">{card.source === "audience" ? t("timeAudience") : t("timeGeneral")}</p>
      <ComposerLink seed={{ at: card.at }} className={MAIN}>{t("scheduleThen")}</ComposerLink>
    </div>
  );
}

function AutoClipCard({ card }: { card: Card<"autoclip"> }) {
  const t = useTranslations("Assistant");
  return (
    <div className={BOX}>
      <p className="line-clamp-2 break-words text-sm font-semibold text-fg">{card.name}</p>
      <p className="text-xs text-fg-muted">
        {card.estimatedMinutes > 0 && `${t("aboutMinutes", { count: card.estimatedMinutes })} `}
        {t("nothingRuns")}
      </p>
      <AssistantLink href={`/dashboard/create/auto-clip?asset=${encodeURIComponent(card.assetId)}`} className={MAIN}>{t("setUpAutoClip")}</AssistantLink>
    </div>
  );
}

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round", className: "h-4 w-4", "aria-hidden": true } as const;
const ICON: Record<LinkItem["kind"], React.ReactNode> = {
  page: <svg {...svg}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18" /></svg>,
  project: <svg {...svg}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M8 3v18M16 3v18M3 12h18" /></svg>,
  clip: <svg {...svg}><rect x="6" y="3" width="12" height="18" rx="2" /><path d="M10.5 9.5v5l4-2.5z" /></svg>,
  asset: <svg {...svg}><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v2" /></svg>,
  help: <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2M12 17h.01" /></svg>,
  invoice: <svg {...svg}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" /></svg>,
  connect: <svg {...svg}><path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7" /></svg>,
};

function LinksCard({ items }: { items: LinkItem[] }) {
  return (
    <ul className="overflow-hidden rounded-2xl border border-line bg-surface-2 divide-y divide-line">
      {items.map((item, i) => (
        <li key={`${item.href}${i}`}>
          <AssistantLink href={item.href} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-surface-3 focus-visible:bg-surface-3">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-surface-3 text-primary">{ICON[item.kind]}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-fg">{item.label}</span>
              {item.detail && <span className="line-clamp-2 block text-xs text-fg-muted">{item.detail}</span>}
            </span>
            <svg {...svg} className="h-4 w-4 flex-shrink-0 text-fg-subtle"><path d="M9 6l6 6-6 6" /></svg>
          </AssistantLink>
        </li>
      ))}
    </ul>
  );
}

const PLATFORM: Record<string, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" };
const STATUS_TONE: Record<string, string> = { posted: "text-success", failed: "text-error", missed: "text-error", your_turn: "text-warning" };

function PostsCard({ card }: { card: Card<"posts"> }) {
  const t = useTranslations("Assistant");
  const when = useWhen();
  return (
    <div className={BOX}>
      <ul className="divide-y divide-line">
        {card.items.map((p) => (
          <li key={p.id} className="flex min-h-14 items-center gap-3 py-2">
            <span className="h-12 w-9 flex-shrink-0 overflow-hidden rounded-md bg-surface-3">
              {p.thumbnailUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL
                <img src={p.thumbnailUrl} alt="" className="h-full w-full object-cover" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-fg">{p.title}</span>
              <span className="block truncate text-xs text-fg-muted">{PLATFORM[p.provider] ?? p.provider} · {p.account}{p.at ? ` · ${when(p.at)}` : ""}</span>
            </span>
            <span className={`flex-shrink-0 text-xs font-medium ${STATUS_TONE[p.status] ?? "text-fg-muted"}`}>{t(`action.postStatus.${p.status}` as never)}</span>
          </li>
        ))}
      </ul>
      <AssistantLink href="/dashboard/social-tracker/posts" className={ALT}>{t("openPosts")}</AssistantLink>
    </div>
  );
}

const PERCENT = new Set(["engagementRate"]);

/** Real numbers from the Social Tracker: four tiles with the change, a line of daily views, posts. */
function StatsCard({ card }: { card: Card<"stats"> }) {
  const t = useTranslations("Assistant");
  // The Social Tracker's own formatter, so a number reads the same in both places.
  const value = (metric: string, v: number | null) => fmtByUnit(v, PERCENT.has(metric) ? "percent" : "count");
  const points = card.series ?? [];
  const max = Math.max(1, ...points.map((p) => p.value));
  const line = points.map((p, i) => `${points.length === 1 ? 50 : (i / (points.length - 1)) * 100},${30 - (p.value / max) * 28}`).join(" ");
  return (
    <div className={BOX}>
      <div>
        <p className="text-xs font-semibold text-fg-muted">{t("stats.period", { days: card.days })}</p>
        {card.accounts.length > 0 && <p className="truncate text-xs text-fg-subtle">{card.accounts.join(" · ")}</p>}
      </div>
      {card.tiles.length > 0 && (
        <dl className="grid grid-cols-2 gap-3">
          {card.tiles.map((tile) => (
            <div key={tile.metric} className="rounded-xl bg-surface-3 px-3 py-2">
              <dt className="text-xs text-fg-muted">{t(`stats.metrics.${tile.metric}` as never)}</dt>
              <dd className="flex items-baseline gap-2">
                <span className="text-xl font-bold tabular-nums text-fg">{value(tile.metric, tile.value)}</span>
                {tile.deltaPct !== null && (
                  <span className={`text-xs font-semibold tabular-nums ${tile.deltaPct > 0 ? "text-success" : tile.deltaPct < 0 ? "text-error" : "text-fg-muted"}`}>
                    {tile.deltaPct > 0 ? "▲" : tile.deltaPct < 0 ? "▼" : ""} {Math.abs(tile.deltaPct).toFixed(1)}%
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {points.length > 1 && (
        <figure>
          <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-16 w-full" role="img" aria-label={t("stats.chart", { days: card.days })}>
            <polyline points={line} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" className="text-primary" />
          </svg>
          <figcaption className="text-[11px] text-fg-subtle">{t("stats.chart", { days: card.days })}</figcaption>
        </figure>
      )}
      {card.posts.length > 0 && (
        <ul className="divide-y divide-line">
          {card.posts.map((p) => {
            const row = (
              <>
                <span className="h-12 w-9 flex-shrink-0 overflow-hidden rounded-md bg-surface-3">
                  {p.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- the platform's own thumbnail
                    <img src={p.thumbnailUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-fg">{p.title}</span>
                  <span className="block truncate text-xs text-fg-muted">{PLATFORM[p.provider] ?? p.provider}</span>
                </span>
                <span className="flex-shrink-0 text-right text-xs tabular-nums text-fg-muted">
                  {p.views !== null && <span className="block text-sm font-semibold text-fg">{t("stats.views", { views: value("views", p.views) })}</span>}
                  {p.engagementRate !== null && t("stats.rate", { rate: value("engagementRate", p.engagementRate) })}
                </span>
              </>
            );
            return (
              <li key={p.id}>
                {p.permalink?.startsWith("https://") ? (
                  <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 py-2 outline-none hover:bg-surface-3 focus-visible:bg-surface-3">{row}</a>
                ) : (
                  <div className="flex min-h-14 items-center gap-3 py-2">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AssistantLink href="/dashboard/social-tracker" className={ALT}>{t("stats.open")}</AssistantLink>
    </div>
  );
}

function BalanceCard({ card }: { card: Card<"balance"> }) {
  const t = useTranslations("Assistant");
  const locale = useLocale();
  const n = (v: number) => v.toLocaleString(locale);
  return (
    <div className={BOX}>
      <p className="text-xs font-semibold text-fg-muted">{t("planName", { plan: card.plan })}</p>
      <dl className="grid grid-cols-2 gap-3">
        {([[t("clipMinutes"), card.minutes, card.week.minutes], [t("aiCredits"), card.credits, card.week.credits]] as const).map(([label, left, spent]) => (
          <div key={label}>
            <dt className="text-xs text-fg-muted">{label}</dt>
            <dd>
              <span className="block text-2xl font-bold tabular-nums text-fg">{n(left)}</span>
              <span className="text-xs text-fg-subtle">{t("spentThisWeek", { amount: n(spent) })}</span>
            </dd>
          </div>
        ))}
      </dl>
      {card.creditsByTool.length > 0 && (
        <div>
          <p className="text-xs text-fg-muted">{t("creditsLast30")}</p>
          <ul className="mt-1 space-y-0.5 text-sm text-fg">
            {card.creditsByTool.map((c) => (
              <li key={c.label} className="flex justify-between gap-3"><span className="truncate">{c.label}</span><span className="tabular-nums">{n(c.credits)}</span></li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <AssistantLink href="/dashboard?billing=1&tab=usage" className={ALT}>{t("seeUsage")}</AssistantLink>
        <AssistantLink href="/dashboard?billing=1&tab=topup" className={ALT}>{t("topUp")}</AssistantLink>
      </div>
    </div>
  );
}
