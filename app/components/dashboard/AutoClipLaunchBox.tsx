"use client";

// Home's hero: one box that starts AutoClip, the way the dashboard's job is
// framed — bring the long video, get clips. Three ways in:
//   • paste a link: goes to the AutoClip page, which probes it
//     (UrlImportField `initialUrl`), with the presets as query params;
//   • Upload: the file uploads right here, OpusClip-style, into the Assets
//     library (useLaunchSource), then "Get clips in 1 click" starts the run;
//   • Assets: pick a video already in the library, same one-click start.
// Phones lead with one big Upload button (and a demo for someone with no
// projects yet) and put the link second: the video is on the phone, a long
// video's link usually isn't. None of the six New Year ad signups, all on
// Android, got past the link-first box (2026-12-31).

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AssetPicker } from "@/app/components/assets/AssetPicker";
import { useOpenPlans } from "@/app/components/billing/BillingOverlayContext";
import { UpgradeOfferCard, useUpgradeOfferState } from "@/app/components/billing/UpgradeOfferCard";
import { useAuth } from "@/app/components/AuthContext";
import { DEFAULT_TEMPLATE_ID, indexForTemplateId } from "@/lib/captions/legacyStyleIndex";
import { ACCEPTED_VIDEO_TYPES, TOO_SHORT_HREF } from "@/lib/autoclip-source";
import { useOnboarding } from "@/app/hooks/useOnboarding";
import { demoHref, useDemoProjects } from "./DemoProjects";
import { useLaunchSource, type LaunchSourceView } from "./useLaunchSource";
import { AUTO_EDIT_POLISH, PolishIcon, WandIcon } from "./autoEditPolish";
import { AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";

type Length = "short" | "standard" | "long";
type Ratio = "9:16" | "1:1" | "16:9";

// The same bands as the AutoClip page's length presets.
const LENGTHS: { id: Length; label: string; min: number; max: number }[] = [
  { id: "short", label: "<30s", min: 5, max: 30 },
  { id: "standard", label: "15–60s", min: 15, max: 60 },
  { id: "long", label: "60s+", min: 60, max: 120 },
];
const RATIOS: Ratio[] = ["9:16", "1:1", "16:9"];
const CLIP_COUNT = 8;

const IcLink = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]" aria-hidden="true"><path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7" /></svg>;
const IcFolder = () => <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true"><path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></svg>;
const IcLibrary = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
const IcX = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" className="w-3 h-3" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;

const LAUNCH_URL_INPUT_ID = "home-launch-url";
const LAUNCH_UPLOAD_ID = "home-launch-upload";

/** Hands focus to the way in this screen leads with: the big Upload button on
 *  a phone (focusing the link would open the keyboard over it), else the link. */
export function focusLaunchBox(): void {
  const upload = document.getElementById(LAUNCH_UPLOAD_ID);
  const shown = !!upload && window.getComputedStyle(upload.parentElement!).display !== "none";
  (shown ? upload : document.getElementById(LAUNCH_URL_INPUT_ID))?.focus();
}

// English only (like HeroTitle): the box's hint, in the words of what the user
// said they make on the welcome screen (User.intendedUse). Other locales keep
// their translated generic hint.
const PLACEHOLDER_BY_USE: Record<string, string> = {
  gaming: "Paste a Twitch VOD or YouTube stream link",
  podcast: "Paste a podcast episode link (YouTube, Vimeo, Drive)",
  education: "Paste a link to a recorded talk or lesson",
  business_marketing: "Paste a webinar, demo or interview link",
};

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** A preset that cycles through its options on click — one compact pill each. */
function CyclePill<T extends string>({ label, value, options, display, onChange }: {
  label: string; value: T; options: readonly T[]; display: (v: T) => string; onChange: (v: T) => void;
}) {
  const next = options[(options.indexOf(value) + 1) % options.length];
  return (
    <button
      type="button"
      onClick={() => onChange(next)}
      aria-label={`${label}: ${display(value)}`}
      title={label}
      className="h-8 rounded-lg border border-line px-2.5 text-xs font-medium text-fg-muted hover:text-fg hover:border-fg/25 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
    >
      {display(value)}
    </button>
  );
}

/** The chosen video, OpusClip-style: frame, name, upload progress. */
function SourceBar({ view, onRemove, onRetry }: { view: LaunchSourceView; onRemove: () => void; onRetry: () => void }) {
  const t = useTranslations("Dashboard");
  const busy = view.state === "uploading" || view.state === "processing";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3.5 px-2 sm:px-0">
      <div className="relative h-[52px] w-[52px] flex-shrink-0">
        <div className="h-full w-full overflow-hidden rounded-xl bg-bg">
          {view.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={view.thumbnailUrl} alt="" className="h-full w-full object-cover" />
          ) : view.localUrl ? (
            <video src={view.localUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" aria-hidden />
          ) : null}
          {busy && (
            <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-bg/60">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-fg/25 border-t-fg" aria-hidden />
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={busy ? t("home.cancelUpload") : t("home.removeVideo")}
          className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface-3 text-fg hover:bg-fg hover:text-bg before:absolute before:-inset-2 before:content-[''] outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
        >
          <IcX />
        </button>
      </div>
      <p className="min-w-0 flex-1 truncate text-[15px] text-fg-muted" title={view.name}>{view.name}</p>
      <p className="flex-shrink-0 text-sm font-semibold tabular-nums text-fg" role="status" aria-live="polite">
        {view.state === "uploading"
          ? t("home.uploadingPct", { percent: view.progress })
          : view.state === "processing"
            ? t("home.processing")
            : view.state === "ready"
              ? t("home.ready")
              : (
                <button type="button" onClick={onRetry} className="text-error underline-offset-2 hover:underline">
                  {t("home.retryUpload")}
                </button>
              )}
      </p>
    </div>
  );
}

type LaunchTab = "clip" | "auto-edit";

const IcClip = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2.5" /><path d="M10.5 9.5l4 2.5-4 2.5z" /></svg>;
const IcScissors = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12" /></svg>;
const IcChevron = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;

/**
 * The box's tabs: clip a long video (AutoClip, the default) or auto-edit a
 * raw take (Auto Edit — "Coming soon" until lib/auto-edit/launch.ts flips),
 * plus a plain link into the editor on the right.
 */
function LaunchTabs({ tab, onTab, uid }: { tab: LaunchTab; onTab: (t: LaunchTab) => void; uid: string }) {
  const t = useTranslations("Dashboard.home");
  const item = (id: LaunchTab, icon: React.ReactNode, label: string, extra?: React.ReactNode) => {
    const on = tab === id;
    return (
      <button
        type="button"
        role="tab"
        id={`${uid}-tab-${id}`}
        aria-selected={on}
        aria-controls={`${uid}-panel-${id}`}
        onClick={() => onTab(id)}
        className={`relative inline-flex h-12 flex-shrink-0 items-center gap-2 rounded-t-[18px] border border-b-0 px-4 text-[15px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/70 sm:px-5 ${
          on ? "border-line bg-surface-2 text-fg" : "border-transparent text-fg-muted hover:text-fg"
        }`}
      >
        {icon}
        {label}
        {extra}
      </button>
    );
  };
  return (
    <div className="home-rise mt-6 flex items-end justify-between gap-2" style={{ "--d": "0.12s" } as React.CSSProperties}>
      <div role="tablist" aria-label={t("tabsLabel")} className="flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
        {item("clip", <span className="text-primary"><IcClip /></span>, t("tabClip"))}
        {item(
          "auto-edit",
          <span className="text-emerald-bright"><WandIcon /></span>,
          t("tabAutoEdit"),
          AUTO_EDIT_LIVE ? null : <span className="rounded-full border border-emerald-bright/40 bg-tint-emerald px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-bright">{t("autoEdit.soon")}</span>,
        )}
      </div>
      <Link
        href="/dashboard/editor"
        className="mb-2.5 inline-flex flex-shrink-0 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-fg-muted outline-none transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/70"
      >
        <IcScissors />
        <span className="hidden sm:inline">{t("tabOpenEditor")}</span>
        <span className="sr-only sm:hidden">{t("tabOpenEditor")}</span>
      </Link>
    </div>
  );
}

/**
 * "Auto-edit footage": a raw take in, a finished Reel out. "Choose video"
 * opens the Auto Edit page for everyone (with the video already picked in
 * this box, if any) — while it is Coming soon, the page lets people look
 * around and shows the Coming-soon popup when they try to edit.
 */
function AutoEditTab({ assetId, uid }: { assetId: string | null; uid: string }) {
  const t = useTranslations("Dashboard.home.autoEdit");
  const href = `/dashboard/auto-edit${assetId ? `?asset=${encodeURIComponent(assetId)}` : ""}`;
  return (
    <div id={`${uid}-panel-auto-edit`} role="tabpanel" aria-labelledby={`${uid}-tab-auto-edit`} className="flex min-h-[148px] flex-col items-center justify-center gap-5 rounded-[20px] border border-dashed border-line-strong px-4 py-8 text-center">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <span className="text-[15px] font-semibold text-fg">{t("dropText")}</span>
        <Link href={href} className="inline-flex h-11 items-center gap-2 rounded-xl bg-fg px-4 text-sm font-semibold text-bg outline-none transition-colors hover:bg-fg/90 focus-visible:ring-2 focus-visible:ring-primary/70">
          {t("chooseVideo")} <IcChevron />
        </Link>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-fg-subtle">
        <span>{t("polishWith")}</span>
        {AUTO_EDIT_POLISH.map((p) => (
          <span key={p} className="inline-flex items-center gap-1.5 text-fg-muted"><PolishIcon name={p} />{t(`polish.${p}`)}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * "Turn long videos into ___", the last words cycling through where clips end
 * up. English only: the other locales put the object mid-sentence, so they
 * keep their translated title as one static line. Screen readers get the plain
 * title either way.
 */
function HeroTitle() {
  const t = useTranslations("Dashboard");
  const locale = useLocale();
  const cls = "home-rise text-center text-[26px] sm:text-[34px] font-bold tracking-tight text-fg leading-tight";
  if (locale !== "en") return <h1 className={cls}>{t("heroTitle")}</h1>;
  const words = t.raw("heroWords") as string[];
  return (
    <h1 className={cls}>
      <span className="sr-only">{t("heroTitle")}</span>
      <span aria-hidden>
        {t("heroLead")}{" "}
        <span className="inline-block h-[1.25em] overflow-hidden align-bottom text-left text-primary">
          <span className="home-words flex flex-col">
            {[...words, words[0]].map((w, i) => <span key={i}>{w}</span>)}
          </span>
        </span>
      </span>
    </h1>
  );
}

export function AutoClipLaunchBox({ offerDemo = false }: {
  /** Someone with no projects yet: offer a finished demo next to Upload (phones). */
  offerDemo?: boolean;
}) {
  const t = useTranslations("Dashboard");
  const openPlans = useOpenPlans("minutes_short");
  const offer = useUpgradeOfferState();
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [length, setLength] = useState<Length>("standard");
  const [ratio, setRatio] = useState<Ratio>("9:16");
  const [captions, setCaptions] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tab, setTab] = useState<LaunchTab>("clip");
  const uid = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const launch = useLaunchSource();
  const view = launch.view;
  const demo = useDemoProjects()[0];
  const { trackEvent } = useOnboarding();
  const { user } = useAuth();
  const locale = useLocale();
  const placeholder =
    (locale === "en" && user?.intendedUse ? PLACEHOLDER_BY_USE[user.intendedUse] : undefined) ??
    t("home.urlPlaceholder");

  function presets(): URLSearchParams {
    const q = new URLSearchParams({ length, ratio });
    if (!captions) q.set("captions", "0");
    return q;
  }

  function openFilePicker() {
    trackEvent("launch_upload_tapped");
    fileRef.current?.click();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (view) {
      const band = LENGTHS.find((l) => l.id === length)!;
      void launch.start({
        minDuration: band.min,
        maxDuration: band.max,
        clipCount: CLIP_COUNT,
        aspectRatio: ratio,
        instructions: "",
        captionTemplateId: captions ? DEFAULT_TEMPLATE_ID : null,
        captionStyleIndex: captions ? indexForTemplateId(DEFAULT_TEMPLATE_ID) : -1,
      });
      return;
    }
    const value = url.trim();
    if (!isHttpUrl(value)) {
      setError(t("home.invalidUrl"));
      return;
    }
    const q = presets();
    q.set("url", value);
    router.push(`/dashboard/create/auto-clip?${q.toString()}`);
  }

  const uploading = view?.state === "uploading" || view?.state === "processing";
  // A plan limit (too big / too long) shows the upgrade card, not red text.
  const limitCard = !!launch.pickLimit && !!launch.pickError;
  const message = (limitCard ? null : launch.pickError) ?? launch.startError ?? (view?.state === "error" ? view.error : null) ?? error;
  const block = launch.paymentBlock;
  // Not enough minutes, on the free plan: the trial is the answer, not "pay
  // with credits" alone.
  const minutesCard = block?.kind === "minutes" && offer.isFree;

  function pasteLinkInstead() {
    launch.clear();
    requestAnimationFrame(() => document.getElementById(LAUNCH_URL_INPUT_ID)?.focus());
  }
  // The AutoClip page, with this video picked and the presets set — for a run
  // that needs the options this box doesn't have.
  const autoClipHref = `/dashboard/create/auto-clip?${presets().toString()}${launch.assetId ? `&asset=${encodeURIComponent(launch.assetId)}` : ""}`;

  return (
    <section className="mx-auto w-full max-w-[800px]">
      <HeroTitle />
      <p className="home-rise mx-auto mt-3 max-w-[560px] text-center text-sm sm:text-[15px] text-fg-muted" style={{ "--d": "0.08s" } as React.CSSProperties}>
        {t("heroSubtitle")}
      </p>

      {/* Until Auto Edit launches, the box is ONE job: paste a link or drop a
          video. The "Coming soon" tab and the "Open editor" link that sat on
          top of it (2026-12-04) pulled new users away: none of the 18 who
          signed up 1-8 Dec ran AutoClip, and the only projects they made were
          empty editor drafts. The editor stays in the header menu and the Tools sidebar. */}
      {AUTO_EDIT_LIVE && <LaunchTabs tab={tab} onTab={setTab} uid={uid} />}
      <div className={`relative rounded-[26px] border border-line bg-surface-2 p-2 sm:p-3 ${AUTO_EDIT_LIVE ? "rounded-tl-none" : "mt-6"}`}>
      {AUTO_EDIT_LIVE && tab === "auto-edit" ? (
        <AutoEditTab assetId={launch.assetId} uid={uid} />
      ) : (
      <form
        id={`${uid}-panel-clip`}
        {...(AUTO_EDIT_LIVE ? { role: "tabpanel", "aria-labelledby": `${uid}-tab-clip` } : { "aria-label": t("heroTitle") })}
        onSubmit={submit}
        noValidate
      >
        {!view && (
          <div className="flex flex-col gap-2.5 px-1.5 pb-3 pt-1.5 sm:hidden">
            <button
              id={LAUNCH_UPLOAD_ID}
              type="button"
              onClick={openFilePicker}
              disabled={launch.checking || launch.starting}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-2 text-[15px] min-[400px]:text-base font-semibold text-on-primary outline-none transition-colors hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-2 disabled:opacity-60"
            >
              <IcFolder />
              {launch.checking ? t("home.checking") : t("home.uploadFromPhone")}
            </button>
            <p className="text-center text-xs text-fg-muted">{t("home.uploadHint")}</p>
            {offerDemo && demo && (
              <Link
                href={demoHref(demo.slug)}
                onClick={() => trackEvent("launch_demo_tapped")}
                className="flex min-h-12 w-full items-center justify-center rounded-2xl border border-line-strong px-4 text-[15px] font-semibold text-fg outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/70"
              >
                {t("home.tryDemoFirst")}
              </Link>
            )}
            <div className="mt-1 flex items-center gap-3 text-xs text-fg-subtle">
              <span className="h-px flex-1 bg-line" aria-hidden />
              {t("home.orPasteLink")}
              <span className="h-px flex-1 bg-line" aria-hidden />
            </div>
          </div>
        )}

        {/* A light circles the box (home-ring-spin); the 1.5px padding is the
            ring, the inner box keeps its own focus border. */}
        <div className="home-rise relative overflow-hidden rounded-[23.5px] p-[1.5px]" style={{ "--d": "0.16s" } as React.CSSProperties}>
        <span className="home-ring-spin" aria-hidden />
        <div
          className={`relative flex flex-col sm:flex-row sm:items-center gap-2 rounded-[22px] border border-transparent bg-surface-3 p-1.5 sm:pl-5 focus-within:border-primary/50 transition-colors ${uploading ? "launch-sweep" : ""}`}
        >
          {view ? (
            <SourceBar view={view} onRemove={launch.clear} onRetry={launch.retryUpload} />
          ) : (
            <label className="relative flex flex-1 min-w-0 items-center gap-3 px-3 sm:px-0">
              <span className="sr-only">{t("home.urlLabel")}</span>
              <span className="text-fg-subtle flex-shrink-0"><IcLink /></span>
              <input
                id={LAUNCH_URL_INPUT_ID}
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setError(null); }}
                placeholder={launch.checking ? t("home.checking") : placeholder}
                aria-invalid={!!error}
                aria-describedby={message ? "launch-error" : undefined}
                className="w-full h-12 sm:h-[52px] bg-transparent text-base text-fg placeholder:text-fg-subtle outline-none"
              />
            </label>
          )}
          <button
            type="submit"
            disabled={!!view && (!launch.ready || launch.starting)}
            // Phones: Upload is the button until there is something to clip.
            className={`${!view && !url.trim() ? "max-sm:hidden " : ""}relative overflow-hidden h-12 sm:h-[52px] flex-shrink-0 rounded-2xl bg-fg px-7 text-base font-semibold text-bg hover:bg-fg/90 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/70 disabled:cursor-not-allowed disabled:bg-fg/30 disabled:text-bg/70 disabled:hover:bg-fg/30`}
          >
            {!view && <span className="home-shine" aria-hidden />}
            <span className="relative">{launch.starting ? t("home.starting") : t("home.getClips")}</span>
          </button>
        </div>
        </div>
        {message && <p id="launch-error" role="alert" className="mt-2 pl-4 text-xs text-error">{message}</p>}
        {launch.pickShort && (
          <Link href={TOO_SHORT_HREF} className="ml-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/70 rounded-lg">
            {t("home.openCaptionStudio")}
          </Link>
        )}
        {launch.oneClip && view && view.state !== "error" && <p className="mt-2 pl-4 text-xs text-fg-muted">{t("home.oneClip")}</p>}
        {limitCard && (
          <div className="mt-3">
            <UpgradeOfferCard
              placement="file_limit"
              title={launch.pickLimit === "size" ? "This file is bigger than your plan allows" : "This video is longer than your plan allows"}
              body={launch.pickError}
              alternative={launch.pickLimit === "size"
                ? { label: "Paste a YouTube or Twitch link instead", onClick: pasteLinkInstead }
                : undefined}
              onDismiss={launch.clear}
            />
          </div>
        )}
        {minutesCard && block?.kind === "minutes" && (
          <div className="mt-3">
            <UpgradeOfferCard
              placement="minutes_short"
              title="Not enough Clip Minutes for this video"
              body={
                <>
                  It needs {block.required ?? "more"} minutes{block.balance != null ? ` and you have ${block.balance}` : ""}. Nothing was charged.
                  {block.overflowCredits ? (
                    <>{" "}<Link href={autoClipHref} className="font-semibold text-primary hover:underline">{t("home.payWithCredits")}</Link></>
                  ) : null}
                </>
              }
            />
          </div>
        )}
        {block && !minutesCard && (
          <div role="alert" className="mt-3 rounded-2xl border border-warning/40 bg-tint-amber px-4 py-3 text-sm text-fg">
            {block.kind === "free_limit" ? (
              <>
                {block.message}{" "}
                <button type="button" onClick={openPlans} className="font-semibold text-primary hover:underline">{t("home.upgrade")}</button>
              </>
            ) : block.kind === "minutes" ? (
              <>
                {t("home.minutesShort")}{" "}
                {block.overflowCredits ? (
                  <Link href={autoClipHref} className="font-semibold text-primary hover:underline">{t("home.payWithCredits")}</Link>
                ) : null}
              </>
            ) : (
              t("home.creditsShort")
            )}
          </div>
        )}

        <div className="home-rise mt-4 flex flex-wrap items-center justify-between gap-3 px-2 sm:pl-[18px]" style={{ "--d": "0.24s" } as React.CSSProperties}>
          <div className="flex items-center gap-5">
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED_VIDEO_TYPES.join(",")}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void launch.chooseFile(f);
              }}
            />
            <button
              type="button"
              onClick={openFilePicker}
              disabled={launch.checking || launch.starting}
              className="max-sm:hidden inline-flex h-9 items-center gap-2 text-sm font-semibold text-fg hover:text-primary transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/70 rounded-lg disabled:opacity-50"
            >
              <span className="text-success"><IcFolder /></span>
              {t("home.upload")}
            </button>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              disabled={launch.starting}
              className="inline-flex h-9 items-center gap-2 text-sm font-semibold text-fg hover:text-primary transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/70 rounded-lg disabled:opacity-50"
            >
              <span className="text-info"><IcLibrary /></span>
              {t("home.assets")}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <CyclePill label={t("home.ratio")} value={ratio} options={RATIOS} display={(r) => r} onChange={setRatio} />
            <CyclePill
              label={t("home.length")}
              value={length}
              options={LENGTHS.map((l) => l.id)}
              display={(id) => LENGTHS.find((l) => l.id === id)!.label}
              onChange={setLength}
            />
            <button
              type="button"
              aria-pressed={captions}
              onClick={() => setCaptions((c) => !c)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${
                captions ? "border-primary/40 text-fg" : "border-line text-fg-muted hover:text-fg"
              }`}
            >
              {captions ? t("home.captionsOn") : t("home.captionsOff")}
            </button>
          </div>
        </div>
      </form>
      )}
      </div>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        accept={["video"]}
        title={t("home.pickFromAssets")}
        onSelect={(asset) => {
          setPickerOpen(false);
          launch.chooseAsset(asset);
        }}
      />
    </section>
  );
}
