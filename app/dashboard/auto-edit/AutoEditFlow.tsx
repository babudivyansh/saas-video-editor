"use client";

// Auto Edit, UI direction "A+" (PRD "AI Auto-Edit"): three guided steps.
//   1. Pick: the video, a style (with a live preview of its look), pace and
//      the layers the AI may add, optional notes → one paid click.
//   2. AI edits: the stages, plus a live feed of what the AI has decided so
//      far (hook, trims, B-roll as it is drawn), polled from GET /api/auto-edit.
//   3. Your video: Before/After, an edit map, quick tweaks (2 credits each,
//      POST /api/auto-edit/tweak), title, rating, captions download.
// The finished edit is an ordinary editor project, so "Open in editor" works.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/app/components/AuthContext";
import { Button } from "@/app/components/ui/Button";
import { Switch } from "@/app/components/ui/Switch";
import { ChevronDown } from "lucide-react";
import { AssetPicker } from "@/app/components/assets/AssetPicker";
import type { PickerAsset } from "@/app/components/assets/assetPickerData";
import { useUploadQueue } from "@/app/dashboard/assets/hooks/useUploadQueue";
import { useOpenPlans } from "@/app/components/billing/BillingOverlayContext";
import { ACCEPTED_VIDEO_TYPES } from "@/lib/autoclip-source";
import {
  AUTO_EDIT_LAYERS,
  DEFAULT_AUTO_EDIT_OPTIONS,
  MAX_VIDEO_SHOTS,
  MAX_OWN_BROLL,
  type AutoEditFormat,
  type AutoEditLayer,
  type AutoEditOptions,
  type AutoEditPace,
} from "@/lib/auto-edit/templates";
import { STYLE_LOOKS, styleLook } from "./styleLooks";
import { autoEditOpenTo } from "@/lib/auto-edit/launch";
import { AutoEditComingSoon } from "./AutoEditComingSoon";
import { PostPanel } from "./PostPanel";
import { BatchView } from "./BatchView";

// ── Shapes from GET /api/auto-edit?projectId= ───────────────────────────────

interface Live {
  templateId?: string;
  hook?: { title: string | null; text: string | null; moved: boolean };
  cuts?: { pauses: number; fillers: number; retakes: number };
  broll?: { prompt: string; ready: boolean }[];
  finishing?: { music: boolean; grade: boolean };
}
interface EditMap {
  durationSec: number;
  hook: { start: number; end: number } | null;
  broll: { start: number; end: number }[];
  zooms: { start: number; end: number }[];
  cuts: number[];
}
interface Status {
  projectId: string;
  title: string;
  status: string;
  progress: number;
  stage: string;
  failureReason: string | null;
  videoUrl: string | null;
  /** The quick 540p draft while the full-quality render finishes. */
  draftUrl?: string | null;
  sourceVideoUrl: string | null;
  source: { assetId: string; name: string; durationSec: number | null } | null;
  meta: { templateId: string; options: AutoEditOptions; live?: Live; inSec?: number; outSec?: number; tweaks?: number; tweakError?: string | null; rating?: "up" | "down" | null; postCopy?: { caption: string; hashtags: string[] } | null };
  editMap: EditMap | null;
  editorHref: string;
}
interface Source { assetId: string | null; name: string; durationSec: number | null; previewUrl: string | null; state: "uploading" | "processing" | "ready" | "error"; progress: number; error?: string }

const LAYER_LABEL: Record<AutoEditLayer, string> = {
  cuts: "Remove pauses", hook: "Hook first", captions: "Captions", zooms: "Zooms", broll: "AI B-roll", graphics: "Motion graphics", sfx: "Sound effects", music: "Music", colour: "Colour grade",
};
const PACES: { id: AutoEditPace; label: string }[] = [{ id: "calm", label: "Calm" }, { id: "balanced", label: "Balanced" }, { id: "fast", label: "Fast" }];
const STAGES = [
  { id: "transcribing", label: "Listening to your video" },
  { id: "planning", label: "Planning the edit" },
  { id: "broll", label: "Making B-roll" },
  { id: "assembling", label: "Putting it together" },
  { id: "rendering", label: "Rendering" },
];
const TWEAKS: { id: string; label: string }[] = [
  { id: "more_zooms", label: "More zooms" }, { id: "calmer", label: "Calmer pace" }, { id: "bigger_captions", label: "Bigger captions" },
  { id: "different_music", label: "Different music" }, { id: "new_broll", label: "New B-roll" }, { id: "keep_order", label: "Keep original order" },
];
const CREDITS = 5;
const MAX_SEC = 180;
const FREE_MAX_SEC = 60;
const TWEAK_CREDITS = 2;
const VIDEO_SHOT_CREDITS = 4;
/** The Agency bulk queue's limit (lib/auto-edit/billing.ts BULK_MAX_VIDEOS). */
const BULK_MAX = 10;
const FORMATS: { id: AutoEditFormat; label: string }[] = [{ id: "short", label: "Short 9:16" }, { id: "long", label: "Long 16:9" }];

function fmt(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "–";
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
const minutesFor = (sec: number | null) => (sec && sec > 0 ? Math.max(1, Math.ceil(sec / 60)) : null);

// ── Small pieces ────────────────────────────────────────────────────────────

function Segmented<T extends string>({ label, value, options, onChange, fill = false }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; fill?: boolean }) {
  return (
    <div role="group" aria-label={label} className={`${fill ? "flex w-full" : "inline-flex"} rounded-full border border-line bg-surface-3 p-1`}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-9 rounded-full px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${fill ? "flex-1" : ""} ${value === o.id ? "bg-surface-1 text-fg shadow-card" : "text-fg-muted hover:text-fg"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** One "More options" row: what it is on the left, its control on the right (stacks on a phone). */
function OptionRow({ title, hint, locked, onUnlock, below, children }: {
  title: string;
  hint: string;
  /** The plan that unlocks it, when this user's doesn't. */
  locked?: string | null;
  onUnlock?: () => void;
  below?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div className="min-w-0 flex-[1_1_160px]">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {title}
            {locked && (
              <button type="button" onClick={onUnlock} className="rounded-full border border-emerald-bright/45 px-2 py-0.5 text-[11px] font-semibold text-emerald-bright outline-none hover:bg-tint-emerald focus-visible:ring-2 focus-visible:ring-emerald-bright">
                {locked}
              </button>
            )}
          </p>
          <p className="mt-0.5 text-xs text-fg-subtle">{hint}</p>
        </div>
        <div className="shrink-0">{children}</div>
      </div>
      {below}
    </div>
  );
}

function Steps({ index }: { index: number }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap gap-2">
      {["Pick a style", "AI edits", "Your video"].map((label, i) => {
        const on = i === index, done = i < index;
        return (
          <li key={label} aria-current={on ? "step" : undefined} className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm ${on ? "border-emerald-bright/50 bg-tint-emerald text-fg" : done ? "border-line text-fg" : "border-line text-fg-subtle"}`}>
            <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${on || done ? "bg-emerald-bright text-canvas" : "bg-surface-3 text-fg-muted"}`}>{done ? "✓" : i + 1}</span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function SparkIcon({ className = "h-5 w-5" }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true"><path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z" /><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></svg>;
}

/** The picker's phone-frame preview of the chosen style over the real video. */
function LivePreview({ styleId, options, previewUrl, title, onShape }: { styleId: string; options: AutoEditOptions; previewUrl: string | null; title: string; onShape?: (landscape: boolean) => void }) {
  const look = styleLook(styleId);
  const L = options.layers;
  const badges = [L.zooms && "Zooms", L.broll && "B-roll", L.music && "Music", L.colour && "Grade"].filter(Boolean) as string[];
  const long = options.format === "long";
  return (
    <div className={`relative mx-auto w-full overflow-hidden border border-line-strong bg-surface-3 ${long ? "aspect-video max-w-[420px] rounded-2xl" : "aspect-[9/16] max-w-[260px] rounded-[26px]"}`}>
      {previewUrl ? (
        <video
          onLoadedMetadata={(e) => onShape?.(e.currentTarget.videoWidth > e.currentTarget.videoHeight)}
          src={previewUrl}
          muted
          playsInline
          autoPlay
          loop
          preload="metadata"
          aria-hidden
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500"
          style={{ transform: `scale(${L.zooms ? look.zoom : 1})`, filter: L.colour ? look.grade : "none" }}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-fg-subtle">Add a video to see it here</div>
      )}
      {L.hook && (
        <p className="absolute inset-x-3 top-[9%] text-center text-[17px] font-extrabold uppercase leading-tight drop-shadow" style={{ fontFamily: look.title.font, color: look.title.color }}>
          {title}
        </p>
      )}
      {L.captions && (
        <p
          className="absolute inset-x-3 bottom-[19%] rounded-md px-1.5 py-0.5 text-center font-extrabold leading-tight drop-shadow"
          style={{ fontFamily: look.caption.font, fontSize: look.caption.size * options.captionScale, color: look.caption.color, background: look.caption.bg, textTransform: look.caption.upper ? "uppercase" : "none" }}
        >
          {look.caption.text}
        </p>
      )}
      <div className="absolute inset-x-2.5 bottom-2.5 flex flex-wrap gap-1">
        {badges.map((b) => <span key={b} className="rounded-full bg-canvas/75 px-2 py-0.5 text-[10px] font-bold uppercase text-fg-muted">{b}</span>)}
      </div>
    </div>
  );
}

// ── The flow ────────────────────────────────────────────────────────────────

export function AutoEditFlow() {
  const router = useRouter();
  const search = useSearchParams();
  const { token, openAuthModal, user } = useAuth();
  const openPlans = useOpenPlans("other");
  const queue = useUploadQueue();
  const fileRef = useRef<HTMLInputElement>(null);

  const [projectId, setProjectId] = useState<string | null>(search.get("project"));
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Pick state
  const [picked, setPicked] = useState<PickerAsset | null>(null);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [styleId, setStyleId] = useState("bold-talker");
  const [options, setOptions] = useState<AutoEditOptions>(DEFAULT_AUTO_EDIT_OPTIONS);
  const [notes, setNotes] = useState("");
  // Short / Long: the user's choice, else the take's own shape (landscape → long).
  const [formatChoice, setFormatChoice] = useState<AutoEditFormat | null>(null);
  const [sourceLandscape, setSourceLandscape] = useState(false);
  const [brandKitName, setBrandKitName] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<{ message: string; upgrade?: boolean } | null>(null);

  // Result state
  const [view, setView] = useState<"after" | "before">("after");
  const [title, setTitle] = useState("");
  const [tweaking, setTweaking] = useState<string | null>(null);
  const [tweakError, setTweakError] = useState<string | null>(null);
  const [nextStyle, setNextStyle] = useState("");
  const [revision, setRevision] = useState("");
  const [revising, setRevising] = useState(false);
  const [revisionNote, setRevisionNote] = useState<string | null>(null);

  // Phase 4: templates proven on real posts, and the Agency bulk list.
  const [topReach, setTopReach] = useState<string[]>([]);
  const [bulk, setBulk] = useState<PickerAsset[]>([]);
  const [pickerFor, setPickerFor] = useState<"source" | "bulk" | "broll">("source");
  // The user's own B-roll clips (library videos or images), offered to the AI before generating any.
  const [ownBroll, setOwnBroll] = useState<PickerAsset[]>([]);
  // "More options" in Fine-tune: folded until opened.
  const [moreOpen, setMoreOpen] = useState(false);
  const batchId = search.get("batch");

  const auth = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : undefined), [token]);

  // Coming soon (lib/auto-edit/launch.ts): everyone can look around, but only
  // admins can upload, pick a video, start or tweak an edit. Everyone else
  // gets the Coming-soon popup on those actions.
  const canUse = autoEditOpenTo(user?.role);
  const [soonOpen, setSoonOpen] = useState(false);
  function openUpload() {
    if (!canUse) { setSoonOpen(true); return; }
    fileRef.current?.click();
  }
  function openLibrary() {
    if (!canUse) { setSoonOpen(true); return; }
    setPickerFor("source");
    setPickerOpen(true);
  }
  function openBulkPicker() {
    if (!canUse) { setSoonOpen(true); return; }
    setPickerFor("bulk");
    setPickerOpen(true);
  }

  // How each template's posts actually did (Phase 4): the proven ones get a badge.
  useEffect(() => {
    if (!auth) return;
    void fetch("/api/auto-edit", { headers: auth })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { reach?: { top?: string[] } } | null) => setTopReach(b?.reach?.top ?? []))
      .catch(() => {});
  }, [auth]);

  // The user's brand kit, applied automatically (Fine-tune can switch it off).
  useEffect(() => {
    if (!auth || !canUse) return;
    void fetch("/api/brand-kits", { headers: auth })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { kits?: { name: string }[] } | null) => setBrandKitName(b?.kits?.[0]?.name ?? null))
      .catch(() => {});
  }, [auth, canUse]);

  // ?asset=<id>: preselect a library video (Home's launch box).
  const assetParam = search.get("asset");
  useEffect(() => {
    if (!assetParam || !auth || picked) return;
    void fetch(`/api/assets/${encodeURIComponent(assetParam)}`, { headers: auth })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (b?.asset?.kind === "video") setPicked(b.asset as PickerAsset); })
      .catch(() => {});
  }, [assetParam, auth, picked]);

  // Poll the run while it works.
  const load = useCallback(async () => {
    if (!projectId || !auth) return;
    const r = await fetch(`/api/auto-edit?projectId=${encodeURIComponent(projectId)}`, { headers: auth, cache: "no-store" });
    if (!r.ok) { setLoadError(r.status === 404 ? "This Auto Edit wasn't found." : "Couldn't load this edit. Retrying…"); return; }
    setLoadError(null);
    const s = (await r.json()) as Status;
    setStatus(s);
    if (s.status !== "processing") setTweaking(null);
    setTitle((t) => (t && s.status === "processing" ? t : s.title));
  }, [projectId, auth]);
  useEffect(() => { void load(); }, [load]);
  const processing = status?.status === "processing";
  useEffect(() => {
    if (!processing) return;
    const id = setInterval(() => { void load(); }, 2000);
    return () => clearInterval(id);
  }, [processing, load]);

  // The chosen source (a library asset, or a file uploading right here).
  const upload = uploadId ? queue.items.find((i) => i.id === uploadId) : null;
  const source: Source | null = picked
    ? { assetId: picked.id, name: picked.name, durationSec: picked.duration, previewUrl: picked.url, state: "ready", progress: 100 }
    : upload
      ? {
          assetId: upload.asset?.id ?? null,
          name: upload.file.name,
          durationSec: upload.asset?.duration ?? null,
          previewUrl: localUrl,
          state: upload.status === "done" || upload.status === "duplicate" ? "ready" : upload.status === "processing" ? "processing" : upload.status === "error" || upload.status === "canceled" ? "error" : "uploading",
          progress: upload.progress,
          error: upload.error,
        }
      : null;

  // "AI suggests …": once the chosen video is in the library, the server
  // transcribes it and picks a style (free to the user, cached for the edit).
  // Only for people who can edit — while Auto Edit is Coming soon that is
  // admins — so nobody else triggers the cost.
  const [suggestion, setSuggestion] = useState<{ assetId: string; templateId: string | null; reason: string | null } | null>(null);
  const suggestAsset = canUse && source?.state === "ready" && source.assetId ? source.assetId : null;
  useEffect(() => {
    if (!suggestAsset || !auth) return;
    let gone = false;
    void fetch("/api/auto-edit/suggest", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ assetId: suggestAsset }) })
      .then(async (r) => (r.status === 200 ? ((await r.json()) as { templateId: string; reason: string | null }) : null))
      .catch(() => null)
      .then((b) => { if (!gone) setSuggestion({ assetId: suggestAsset, templateId: b?.templateId ?? null, reason: b?.reason ?? null }); });
    return () => { gone = true; };
  }, [suggestAsset, auth]);
  const suggestionHere = suggestAsset && suggestion?.assetId === suggestAsset ? suggestion : null;
  const suggesting = !!suggestAsset && !suggestionHere;
  const suggestedId = suggestionHere?.templateId ?? null;

  function clearSource() {
    if (upload && (upload.status === "uploading" || upload.status === "paused")) queue.cancel(upload.id);
    if (uploadId) queue.dismiss(uploadId);
    if (localUrl) URL.revokeObjectURL(localUrl);
    setPicked(null); setUploadId(null); setLocalUrl(null); setStartError(null);
  }
  async function chooseFile(f: File) {
    clearSource();
    const [id] = await queue.addFiles([f]);
    setUploadId(id ?? null);
    setLocalUrl(URL.createObjectURL(f));
  }

  const toggleLayer = (l: AutoEditLayer) => setOptions((o) => ({ ...o, layers: { ...o.layers, [l]: !o.layers[l] } }));
  const layersOn = AUTO_EDIT_LAYERS.filter((l) => options.layers[l]).length;
  const minutes = minutesFor(source?.durationSec ?? null);
  const format: AutoEditFormat = formatChoice ?? (sourceLandscape ? "long" : "short");
  const runOptions: AutoEditOptions = { ...options, format, brandKit: options.brandKit && !!brandKitName, ownBroll: ownBroll.map((a) => a.id) };
  const tier = user?.tier ?? "free";
  // Bulk edit is the Agency (Studio) plan's; admins can try it before launch.
  const canBulk = canUse && (tier === "studio" || user?.role === "ADMIN");
  const includedShots = tier === "studio" ? 4 : tier === "pro" ? 2 : 0;
  const paidShots = tier === "free" ? 0 : Math.max(0, options.videoShots - includedShots);
  const credits = CREDITS + paidShots * VIDEO_SHOT_CREDITS;
  // The plan's length limit, checked before the paid click (the API enforces it too).
  const maxSec = user?.tier === "free" ? FREE_MAX_SEC : MAX_SEC;
  const tooLong = !!source?.durationSec && source.durationSec > maxSec + 1;
  const canUse4k = tier === "pro" || tier === "studio";
  // What "More options" has switched on, for its folded summary.
  const extrasOn = [
    options.videoShots > 0 && tier !== "free" ? `${options.videoShots} AI video shot${options.videoShots > 1 ? "s" : ""}` : null,
    ownBroll.length ? `${ownBroll.length} own clip${ownBroll.length > 1 ? "s" : ""}` : null,
    options.quality === "4k" ? "4K" : null,
    options.fixLines ? "Slip fix" : null,
    brandKitName && options.brandKit ? "Brand kit" : null,
  ].filter((x): x is string => Boolean(x));

  async function start() {
    if (!token) { openAuthModal("login", "Auto Edit"); return; }
    if (!canUse) { setSoonOpen(true); return; }
    if (!source?.assetId || source.state !== "ready") return;
    setStarting(true); setStartError(null);
    try {
      if (bulk.length > 0) {
        const r = await fetch("/api/auto-edit/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ assetIds: [source.assetId, ...bulk.map((b) => b.id)], templateId: styleId, options: runOptions, instructions: notes.trim() || undefined }),
        });
        const b = await r.json().catch(() => ({}));
        if (!r.ok) { setStartError({ message: typeof b.error === "string" ? b.error : "Couldn't start the bulk edit.", upgrade: r.status === 402 || b.code === "plan" }); return; }
        router.replace(`/dashboard/auto-edit?batch=${encodeURIComponent(b.batchId)}`);
        return;
      }
      const r = await fetch("/api/auto-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ assetId: source.assetId, templateId: styleId, options: runOptions, instructions: notes.trim() || undefined }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) {
        setStartError({ message: typeof b.error === "string" ? b.error : "Couldn't start Auto Edit.", upgrade: r.status === 402 || b.code === "free_limit" || b.code === "length" });
        return;
      }
      setProjectId(b.projectId);
      setStatus(null);
      router.replace(`/dashboard/auto-edit?project=${encodeURIComponent(b.projectId)}`);
    } finally {
      setStarting(false);
    }
  }

  async function runTweak(tweak: string, templateId?: string) {
    if (!projectId || !token) return;
    if (!canUse) { setSoonOpen(true); return; }
    setTweaking(tweak); setTweakError(null);
    const r = await fetch("/api/auto-edit/tweak", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ projectId, tweak, ...(templateId ? { templateId } : {}) }),
    });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) { setTweaking(null); setTweakError(typeof b.error === "string" ? b.error : "Couldn't start the tweak."); return; }
    setView("after");
    await load();
  }

  async function revise() {
    const message = revision.trim();
    if (!projectId || !token || !message) return;
    if (!canUse) { setSoonOpen(true); return; }
    setRevising(true); setTweakError(null); setRevisionNote(null);
    try {
      const r = await fetch("/api/auto-edit/revise", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ projectId, message }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setTweakError(typeof b.error === "string" ? b.error : "Couldn't start that change."); return; }
      setRevision("");
      setRevisionNote(typeof b.summary === "string" ? b.summary : null);
      setTweaking("revise");
      setView("after");
      await load();
    } finally {
      setRevising(false);
    }
  }

  async function patch(body: Record<string, unknown>) {
    if (!projectId || !token) return;
    await fetch("/api/auto-edit", { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ projectId, ...body }) }).catch(() => {});
  }
  async function downloadSrt() {
    if (!projectId || !token) return;
    const r = await fetch(`/api/auto-edit/srt?projectId=${encodeURIComponent(projectId)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return;
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url; a.download = `${(title || "captions").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "captions"}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  }
  function startOver() {
    setProjectId(null); setStatus(null); clearSource(); setTweakError(null);
    router.replace("/dashboard/auto-edit");
  }

  const screen: "pick" | "progress" | "result" | "failed" =
    !projectId ? "pick" : !status ? "progress" : status.status === "completed" ? "result" : status.status === "failed" ? "failed" : "progress";
  const stepIndex = screen === "pick" ? 0 : screen === "result" ? 2 : 1;
  const heading = batchId ? "Your bulk edit" : screen === "pick" ? "Turn your raw take into a finished Reel" : screen === "result" ? "Your video is ready" : screen === "failed" ? "This edit didn't finish" : tweaking || (status?.meta.tweaks && processing) ? "Re-editing your video…" : "Editing your video…";

  return (
    <main className="mx-auto w-full max-w-[1180px] px-4 py-7 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-bright">Auto Edit</p>
          <h1 className="mt-1.5 text-2xl font-bold text-fg sm:text-[28px]">{heading}</h1>
        </div>
        {!batchId && <Steps index={stepIndex} />}
      </header>

      {loadError && <p role="alert" className="mt-4 text-sm text-warning">{loadError}</p>}

      {batchId && token && <BatchView batchId={batchId} token={token} />}

      {!batchId && screen === "pick" && (
        <section className="mt-6 flex flex-wrap items-start gap-6">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
            <SourceRow
              source={source}
              onUpload={openUpload}
              onLibrary={openLibrary}
              onRemove={clearSource}
              onRetry={() => upload && queue.retry(upload.id)}
            />
            {canBulk && source?.assetId && (
              <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-fg-muted">
                    <span className="font-semibold text-fg">Bulk edit</span> · same style and settings for up to {BULK_MAX} videos, each billed like a single edit
                  </p>
                  <Button type="button" size="sm" variant="secondary" disabled={bulk.length + 1 >= BULK_MAX} onClick={openBulkPicker}>Add another video</Button>
                </div>
                {bulk.length > 0 && (
                  <ul className="flex flex-wrap gap-2">
                    {bulk.map((b) => (
                      <li key={b.id} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface-3 py-1 pl-3 pr-1 text-sm text-fg">
                        <span className="max-w-[180px] truncate">{b.name}</span>
                        <button type="button" aria-label={`Remove ${b.name}`} onClick={() => setBulk((x) => x.filter((y) => y.id !== b.id))} className="h-6 w-6 rounded-full text-fg-muted hover:text-fg outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">×</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPTED_VIDEO_TYPES.join(",")}
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void chooseFile(f); }}
            />

            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-bright/30 bg-tint-emerald px-4 py-3.5">
              <span className={`text-emerald-bright ${suggesting ? "animate-pulse" : ""}`}><SparkIcon /></span>
              {suggesting ? (
                <p className="min-w-[220px] flex-1 text-sm text-fg-muted">Listening to your video to suggest a style…</p>
              ) : suggestedId ? (
                <>
                  <p className="min-w-[220px] flex-1 text-sm text-fg">
                    <span className="font-semibold">AI suggests {styleLook(suggestedId).label}.</span>{" "}
                    {suggestionHere?.reason && <span className="text-fg-muted">{suggestionHere.reason}</span>}
                  </p>
                  <button type="button" onClick={() => setStyleId(suggestedId)} disabled={styleId === suggestedId} className="min-h-9 rounded-full border border-emerald-bright/50 px-3.5 text-sm font-semibold text-emerald-bright hover:bg-emerald-bright/10 disabled:opacity-60 outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">
                    {styleId === suggestedId ? "Selected" : "Use it"}
                  </button>
                </>
              ) : (
                <>
                  <p className="min-w-[220px] flex-1 text-sm text-fg">
                    <span className="font-semibold">Not sure which style?</span>{" "}
                    <span className="text-fg-muted">Pick “Let AI choose” and it decides after it has listened to your video.</span>
                  </p>
                  <button type="button" onClick={() => setStyleId("auto")} className="min-h-9 rounded-full border border-emerald-bright/50 px-3.5 text-sm font-semibold text-emerald-bright hover:bg-emerald-bright/10 outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">
                    Let AI choose
                  </button>
                </>
              )}
            </div>

            <div>
              <h2 className="text-[17px] font-semibold text-fg">Style</h2>
              <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                {STYLE_LOOKS.map((s) => {
                  const on = s.id === styleId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setStyleId(s.id)}
                      className={`relative flex min-h-[84px] flex-col gap-1.5 rounded-2xl border-2 p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright bg-tint-emerald" : "border-line bg-panel hover:border-line-strong"}`}
                    >
                      <span className="flex items-center gap-2">
                        {s.id === "auto" ? <span className="text-emerald-bright"><SparkIcon className="h-3.5 w-3.5" /></span> : <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.swatch }} />}
                        <span className="text-sm font-semibold text-fg">{s.label}</span>
                      </span>
                      <span className="text-xs leading-snug text-fg-muted">{s.best}</span>
                      {s.id === suggestedId ? (
                        <span className="absolute -top-2.5 right-2.5 rounded-full bg-emerald-bright px-2 py-0.5 text-[10px] font-bold tracking-wide text-canvas">AI PICK</span>
                      ) : topReach.includes(s.id) ? (
                        <span title="Among the styles whose posts reach the most people" className="absolute -top-2.5 right-2.5 rounded-full border border-emerald-bright/50 bg-surface-2 px-2 py-0.5 text-[10px] font-bold tracking-wide text-emerald-bright">TOP REACH</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <section aria-labelledby="ae-finetune" className="flex flex-col gap-5 rounded-[18px] border border-line bg-panel p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="ae-finetune" className="text-[17px] font-semibold text-fg">Fine-tune</h2>
                <p className="text-xs text-fg-subtle">Optional. The style sets good defaults.</p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Pace</span>
                  <Segmented fill label="Pace" value={options.pace} options={PACES} onChange={(pace) => setOptions((o) => ({ ...o, pace }))} />
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Format</span>
                  <Segmented fill label="Format" value={format} options={FORMATS} onChange={(f) => setFormatChoice(f)} />
                  <span className="text-xs text-fg-subtle">{format === "long" ? "YouTube: chapters, end card, fewer zooms" : "Reels, Shorts and TikTok"}</span>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">What the AI adds</span>
                  <span className="text-xs text-fg-subtle">{layersOn} of {AUTO_EDIT_LAYERS.length} on</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {AUTO_EDIT_LAYERS.map((l) => {
                    const on = options.layers[l];
                    return (
                      <button
                        key={l}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleLayer(l)}
                        className={`inline-flex min-h-[38px] items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright/55 bg-tint-emerald text-fg" : "border-line-strong text-fg-muted hover:text-fg"}`}
                      >
                        <span aria-hidden className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border text-[9px] font-extrabold ${on ? "border-emerald-bright bg-emerald-bright text-canvas" : "border-line-strong"}`}>{on ? "✓" : ""}</span>
                        {LAYER_LABEL[l]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-expanded={moreOpen}
                  aria-controls="ae-more-options"
                  onClick={() => setMoreOpen((v) => !v)}
                  className="flex min-h-[40px] items-center justify-between gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright"
                >
                  <span className="shrink-0 whitespace-nowrap text-xs font-semibold uppercase tracking-wider text-fg-subtle">More options</span>
                  <span className="flex min-w-0 items-center gap-2 text-xs text-fg-muted">
                    <span className="truncate">{extrasOn.length > 0 ? extrasOn.join(" · ") : "AI video, own B-roll, 4K, slip fix"}</span>
                    <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-fg-subtle transition-transform ${moreOpen ? "rotate-180" : ""}`} />
                  </span>
                </button>
                {moreOpen && (
                  <div id="ae-more-options" className="divide-y divide-line rounded-2xl border border-line bg-surface-2">
                    <OptionRow
                      title="AI video shots"
                      hint={tier === "free" ? "Generated video instead of B-roll images" : `Generated video instead of B-roll images · ${includedShots ? `${includedShots} included, then ` : ""}${VIDEO_SHOT_CREDITS} credits each`}
                      locked={tier === "free" ? "Paid plans" : null}
                      onUnlock={openPlans}
                    >
                      <div className="inline-flex items-center rounded-full border border-line-strong bg-surface-1">
                        <button type="button" aria-label="Fewer AI video shots" disabled={tier === "free" || options.videoShots === 0} onClick={() => setOptions((o) => ({ ...o, videoShots: o.videoShots - 1 }))} className="h-9 w-9 rounded-l-full text-fg-muted hover:text-fg disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">−</button>
                        <span className="min-w-8 text-center text-sm font-semibold text-fg" aria-live="polite">{tier === "free" ? 0 : options.videoShots}</span>
                        <button type="button" aria-label="More AI video shots" disabled={tier === "free" || options.videoShots >= MAX_VIDEO_SHOTS} onClick={() => setOptions((o) => ({ ...o, videoShots: o.videoShots + 1 }))} className="h-9 w-9 rounded-r-full text-fg-muted hover:text-fg disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">+</button>
                      </div>
                    </OptionRow>
                    <OptionRow
                      title="Your own B-roll"
                      hint={`Shots you filmed. The AI cuts to them before generating any (up to ${MAX_OWN_BROLL}).`}
                      below={ownBroll.length > 0 && (
                        <ul className="flex flex-wrap gap-2">
                          {ownBroll.map((b) => (
                            <li key={b.id} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface-3 py-1 pl-3 pr-1 text-sm text-fg">
                              <span className="max-w-[180px] truncate">{b.name}</span>
                              <button type="button" aria-label={`Remove ${b.name}`} onClick={() => setOwnBroll((x) => x.filter((y) => y.id !== b.id))} className="h-6 w-6 rounded-full text-fg-muted hover:text-fg outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">×</button>
                            </li>
                          ))}
                        </ul>
                      )}
                    >
                      <Button type="button" size="sm" variant="secondary" disabled={ownBroll.length >= MAX_OWN_BROLL} onClick={() => { setPickerFor("broll"); setPickerOpen(true); }}>
                        {ownBroll.length ? "Add more" : "Add clips"}
                      </Button>
                    </OptionRow>
                    <OptionRow title="Export in 4K" hint="Sharper on big screens. Takes longer to render." locked={canUse4k ? null : "Pro and Agency"} onUnlock={openPlans}>
                      <Switch label="Export in 4K" disabled={!canUse4k} checked={options.quality === "4k"} onChange={(on) => setOptions((o) => ({ ...o, quality: on ? "4k" : "1080p" }))} />
                    </OptionRow>
                    <OptionRow title="Fix a slip in my voice" hint="Re-says a clearly wrong word or number in your own voice. The voice copy is deleted right after.">
                      <Switch label="Fix a slip in my voice" checked={options.fixLines} onChange={(on) => setOptions((o) => ({ ...o, fixLines: on }))} />
                    </OptionRow>
                    {brandKitName && (
                      <OptionRow title={`Brand kit · ${brandKitName}`} hint="Your caption style, colour and logo">
                        <Switch label="Use my brand kit" checked={options.brandKit} onChange={(on) => setOptions((o) => ({ ...o, brandKit: on }))} />
                      </OptionRow>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="ae-notes" className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Tell the AI anything</label>
                <input
                  id="ae-notes"
                  type="text"
                  value={notes}
                  maxLength={500}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. it's for a skincare brand, keep it calm, end with “link in bio”"
                  className="h-11 w-full rounded-xl border border-line-strong bg-surface-2 px-3.5 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
                />
              </div>
            </section>
          </div>

          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 rounded-3xl border border-line-strong bg-panel-raised p-4 lg:sticky lg:top-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Live style preview</p>
            <LivePreview styleId={styleId} options={runOptions} previewUrl={source?.previewUrl ?? null} title="Your hook here" onShape={setSourceLandscape} />
            <p className="text-center text-sm text-fg-muted">
              {styleLook(styleId).label} · {PACES.find((p) => p.id === options.pace)!.label} pace · {layersOn} of {AUTO_EDIT_LAYERS.length} AI layers on
            </p>
            <dl className="space-y-1 border-t border-line pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">Cost</dt><dd className="text-fg">{minutes ? `${minutes} Clip Minute${minutes > 1 ? "s" : ""} + ${credits} credits` : `${credits} credits + Clip Minutes`}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">Ready in</dt><dd className="text-fg">about 2–3 min</dd></div>
            </dl>
            {tooLong && (
              <p role="alert" className="text-sm text-warning">
                {maxSec === FREE_MAX_SEC
                  ? "On the Free plan Auto Edit takes videos up to 1 minute. Upgrade for up to 3 minutes, or pick a shorter video."
                  : "Auto Edit takes videos up to 3 minutes. For longer videos, use AutoClip."}{" "}
                {maxSec === FREE_MAX_SEC && <button type="button" onClick={openPlans} className="font-semibold text-emerald-bright underline-offset-2 hover:underline">See plans</button>}
              </p>
            )}
            {startError && (
              <p role="alert" className="text-sm text-error">
                {startError.message}{" "}
                {startError.upgrade && <button type="button" onClick={openPlans} className="font-semibold text-emerald-bright underline-offset-2 hover:underline">See plans</button>}
              </p>
            )}
            <Button type="button" size="lg" onClick={start} loading={starting} disabled={!source?.assetId || source.state !== "ready" || tooLong} className="w-full">
              {bulk.length > 0 ? `Edit ${bulk.length + 1} videos` : "Edit my video"}
            </Button>
            {!source && <p className="text-center text-xs text-fg-subtle">Upload a video up to 3 minutes to start.</p>}
          </aside>
        </section>
      )}

      {!batchId && screen === "progress" && <ProgressView status={status} />}

      {!batchId && screen === "failed" && status && (
        <section className="mt-8 max-w-xl rounded-3xl border border-line bg-panel p-6">
          <p className="text-base text-fg">{status.failureReason ?? "Something went wrong while editing."}</p>
          <p className="mt-2 text-sm text-fg-muted">You weren&rsquo;t charged for it.</p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <Button type="button" onClick={startOver}>Start a new edit</Button>
            <Button type="button" variant="secondary" href={status.editorHref}>Open in editor</Button>
          </div>
        </section>
      )}

      {!batchId && screen === "result" && status && (
        <section className="mt-6 flex flex-wrap items-start gap-7">
          <div className="flex min-w-[280px] flex-[0_1_360px] flex-col gap-3">
            <div className="self-center">
              <Segmented label="Compare" value={view} options={[{ id: "before", label: "Before" }, { id: "after", label: "After" }]} onChange={setView} />
            </div>
            <div className={`relative overflow-hidden border border-line-strong bg-surface-3 ${status.meta.options.format === "long" ? "aspect-video rounded-2xl" : "aspect-[9/16] rounded-[28px]"}`}>
              <video
                key={view}
                src={(view === "after" ? status.videoUrl : status.sourceVideoUrl) ?? undefined}
                controls
                playsInline
                preload="metadata"
                className="absolute inset-0 h-full w-full bg-canvas object-contain"
              />
              <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-canvas/75 px-2.5 py-1 text-[11px] font-bold text-fg-muted">
                {view === "after" ? `Edited · ${fmt(status.meta.outSec)}` : `Raw take · ${fmt(status.meta.inSec ?? status.source?.durationSec)}`}
              </span>
            </div>
          </div>

          <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5">
            <div>
              <p className="text-sm font-semibold text-success">
                Ready · {styleLook(status.meta.live?.templateId ?? status.meta.templateId).label} · {PACES.find((p) => p.id === status.meta.options.pace)?.label} pace
              </p>
              <label htmlFor="ae-title" className="sr-only">Video title</label>
              <input
                id="ae-title"
                type="text"
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => { if (title.trim() && title.trim() !== status.title) void patch({ title }); }}
                className="mt-1.5 w-full border-0 border-b border-dashed border-line-strong bg-transparent py-1.5 text-2xl font-bold text-fg outline-none focus-visible:border-emerald-bright"
              />
              <p className="mt-1.5 text-sm text-fg-muted">{fmt(status.meta.inSec)} of footage → {fmt(status.meta.outSec)} finished · 9:16 · {user?.tier === "free" ? "720p (Free plan)" : "1080p"}</p>
            </div>

            {status.editMap && <EditMapBar map={status.editMap} />}

            <div>
              <p className="text-sm font-semibold text-fg-muted">
                Quick tweaks <span className="font-normal text-fg-subtle">· re-edit in about a minute, {TWEAK_CREDITS} credits</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {TWEAKS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!!tweaking}
                    onClick={() => void runTweak(t.id)}
                    className="min-h-[38px] rounded-full border border-line-strong bg-surface-3 px-3.5 text-sm font-semibold text-fg transition-colors hover:border-emerald-bright/50 disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright"
                  >
                    {tweaking === t.id ? "Starting…" : t.label}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label htmlFor="ae-restyle" className="text-sm text-fg-muted">Try another style</label>
                <select
                  id="ae-restyle"
                  value={nextStyle}
                  onChange={(e) => setNextStyle(e.target.value)}
                  className="h-9 rounded-full border border-line-strong bg-surface-3 px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright"
                >
                  <option value="">Choose…</option>
                  {STYLE_LOOKS.filter((s) => s.id !== "auto" && s.id !== (status.meta.live?.templateId ?? status.meta.templateId)).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
                <Button type="button" size="sm" variant="secondary" disabled={!nextStyle || !!tweaking} onClick={() => void runTweak("style", nextStyle)}>
                  Re-edit · {TWEAK_CREDITS} credits
                </Button>
              </div>
              <form
                className="mt-3"
                onSubmit={(e) => { e.preventDefault(); void revise(); }}
              >
                <label htmlFor="ae-revise" className="text-sm font-semibold text-fg-muted">
                  Tell the AI what to change <span className="font-normal text-fg-subtle">· {TWEAK_CREDITS} credits</span>
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="ae-revise"
                    type="text"
                    value={revision}
                    maxLength={300}
                    onChange={(e) => setRevision(e.target.value)}
                    placeholder="e.g. cut the part about pricing, calmer music, bigger captions"
                    className="h-10 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface-2 px-3.5 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
                  />
                  <Button type="submit" size="sm" disabled={!revision.trim() || revising || !!tweaking}>{revising ? "Reading…" : "Re-edit"}</Button>
                </div>
                {revisionNote && <p className="mt-1.5 text-sm text-emerald-bright">AI: {revisionNote}</p>}
              </form>
              {(tweakError || status.meta.tweakError) && <p role="alert" className="mt-2 text-sm text-error">{tweakError ?? status.meta.tweakError}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button type="button" size="lg" href={status.videoUrl ?? undefined} disabled={!status.videoUrl}>Download video</Button>
              <Button type="button" size="lg" variant="secondary" href={status.editorHref}>Open in editor</Button>
              <Button type="button" size="lg" variant="secondary" onClick={startOver}>New edit</Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <button type="button" onClick={() => void downloadSrt()} className="text-sm font-semibold text-emerald-bright underline-offset-2 hover:underline outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright rounded">
                Download captions (.srt)
              </button>
              <Rating
                value={status.meta.rating ?? null}
                onChange={(rating) => {
                  setStatus((s) => (s ? { ...s, meta: { ...s.meta, rating } } : s));
                  void patch({ rating });
                }}
              />
            </div>

            {token && projectId && (
              <PostPanel
                key={status.videoUrl ?? "none"}
                projectId={projectId}
                token={token}
                title={title}
                postCopy={status.meta.postCopy}
                onBlocked={() => { if (canUse) return false; setSoonOpen(true); return true; }}
              />
            )}
          </div>
        </section>
      )}

      <AutoEditComingSoon open={soonOpen} onClose={() => setSoonOpen(false)} />

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        accept={pickerFor === "broll" ? ["video", "image"] : ["video"]}
        title={pickerFor === "broll" ? "Add your own B-roll" : "Pick a video to edit"}
        onSelect={(asset) => {
          setPickerOpen(false);
          if (pickerFor === "broll") {
            if (asset.id !== source?.assetId) setOwnBroll((x) => (x.some((y) => y.id === asset.id) ? x : [...x, asset].slice(0, MAX_OWN_BROLL)));
            return;
          }
          if (pickerFor === "bulk") {
            if (asset.id !== source?.assetId) setBulk((x) => (x.some((y) => y.id === asset.id) ? x : [...x, asset].slice(0, BULK_MAX - 1)));
            return;
          }
          clearSource();
          setPicked(asset);
        }}
      />
    </main>
  );
}

// ── Pick: the video row ─────────────────────────────────────────────────────

function SourceRow({ source, onUpload, onLibrary, onRemove, onRetry }: { source: Source | null; onUpload: () => void; onLibrary: () => void; onRemove: () => void; onRetry: () => void }) {
  if (!source) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-panel px-4 py-5">
        <p className="min-w-[200px] flex-1 text-sm text-fg-muted">Add your raw footage — one take, up to 3 minutes.</p>
        <Button type="button" variant="secondary" onClick={onUpload}>Upload video</Button>
        <Button type="button" variant="secondary" onClick={onLibrary}>From Assets</Button>
      </div>
    );
  }
  const status = source.state === "uploading" ? `Uploading ${source.progress}%` : source.state === "processing" ? "Processing…" : source.state === "error" ? (source.error ?? "Upload failed") : `${fmt(source.durationSec)} · ready`;
  return (
    <div className="flex flex-wrap items-center gap-3.5 rounded-2xl border border-line bg-panel px-3.5 py-3">
      <div aria-hidden className="h-[50px] w-[38px] overflow-hidden rounded-lg bg-surface-3">
        {source.previewUrl && <video src={source.previewUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />}
      </div>
      <div className="min-w-[180px] flex-1">
        <p className="truncate text-[15px] font-semibold text-fg" title={source.name}>{source.name}</p>
        <p role="status" aria-live="polite" className={`mt-0.5 text-sm ${source.state === "error" ? "text-error" : "text-fg-muted"}`}>{status}</p>
      </div>
      {source.state === "error" && <Button type="button" size="sm" variant="secondary" onClick={onRetry}>Retry</Button>}
      <Button type="button" size="sm" variant="secondary" onClick={onRemove}>Change video</Button>
    </div>
  );
}

// ── Progress ────────────────────────────────────────────────────────────────

function ProgressView({ status }: { status: Status | null }) {
  const pct = status?.progress ?? 0;
  const active = Math.max(0, STAGES.findIndex((s) => s.id === status?.stage));
  const live = status?.meta.live;
  const brollReady = live?.broll?.filter((b) => b.ready).length ?? 0;
  return (
    <section className="mt-6 flex flex-wrap items-start gap-6">
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 rounded-3xl border border-line bg-panel p-5">
        <div>
          <div className="flex justify-between text-sm"><span className="font-semibold text-fg">{STAGES[active]?.label ?? "Starting…"}</span><span className="text-fg-muted">{pct}%</span></div>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Edit progress">
            <div className="h-full rounded-full bg-emerald-bright transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <ul className="flex flex-col">
          {STAGES.map((s, i) => {
            const done = i < active, on = i === active;
            return (
              <li key={s.id} className={`flex items-center gap-3 py-2 text-sm ${done || on ? "text-fg" : "text-fg-subtle"}`}>
                <span aria-hidden className={`flex h-[22px] w-[22px] items-center justify-center rounded-full border text-xs font-extrabold ${done ? "border-emerald-bright bg-emerald-bright text-canvas" : on ? "border-emerald-bright" : "border-line-strong"}`}>{done ? "✓" : ""}</span>
                {s.label}{on && <span className="sr-only"> (in progress)</span>}
              </li>
            );
          })}
        </ul>
        <p className="text-sm text-fg-subtle">You can leave — we&rsquo;ll notify you when it&rsquo;s ready.</p>
      </div>

      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-3" aria-live="polite">
        {status?.draftUrl && (
          <div className="flex flex-col gap-2 rounded-3xl border border-line bg-panel p-4">
            <p className="text-sm font-semibold text-fg">Draft preview <span className="font-normal text-fg-subtle">· lower quality, the full video is finishing</span></p>
            <video
              src={status.draftUrl}
              controls
              playsInline
              className={`mx-auto w-full rounded-2xl bg-surface-3 ${status.meta.options.format === "long" ? "aspect-video max-w-[520px]" : "aspect-[9/16] max-w-[260px]"}`}
            />
          </div>
        )}
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Live from the AI</p>
        {!live?.hook && !live?.cuts && (
          <div className="rounded-[18px] border border-line bg-panel p-4 text-sm text-fg-muted">Listening to your video. The AI&rsquo;s decisions will show up here.</div>
        )}
        {live?.hook && (live.hook.text || live.hook.title) && (
          <div className="rounded-[18px] border border-info/40 bg-panel p-4">
            <p className="text-xs font-bold uppercase text-info">Hook found{live.hook.moved ? " · moved to the first second" : ""}</p>
            {live.hook.text && <p className="mt-1.5 text-lg font-bold text-fg">“{live.hook.text}”</p>}
            {live.hook.title && <p className="mt-1 text-sm text-fg-muted">On-screen title: <span className="text-fg">{live.hook.title}</span></p>}
          </div>
        )}
        {live?.cuts && (
          <div className="flex flex-wrap items-center gap-6 rounded-[18px] border border-line bg-panel p-4">
            <p className="w-full text-xs font-bold uppercase text-error">Trimmed</p>
            {[{ n: live.cuts.pauses, label: "long pauses" }, { n: live.cuts.fillers, label: "“um” / “uh”" }, { n: live.cuts.retakes, label: live.cuts.retakes === 1 ? "retake" : "retakes" }].map((c) => (
              <div key={c.label}><p className="text-2xl font-bold text-fg">{c.n}</p><p className="mt-0.5 text-xs text-fg-muted">{c.label}</p></div>
            ))}
          </div>
        )}
        {live?.broll && live.broll.length > 0 && (
          <div className="rounded-[18px] border border-line bg-panel p-4">
            <p className="text-xs font-bold uppercase text-success">AI B-roll · {brollReady} of {live.broll.length} ready</p>
            <ul className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
              {live.broll.map((b, i) => (
                <li key={i} className={`rounded-xl border p-2.5 text-xs leading-snug ${b.ready ? "border-emerald-bright/40 text-fg" : "border-line text-fg-muted"}`}>
                  <span className="block font-semibold">{b.ready ? "Ready" : "Drawing…"}</span>
                  <span className="mt-1 block">{b.prompt}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {live?.finishing && (live.finishing.music || live.finishing.grade) && (
          <div className="rounded-[18px] border border-line bg-panel p-4 text-sm text-fg">
            <span className="text-xs font-bold uppercase text-warning">Finishing</span>
            <span className="ml-2.5">{[live.finishing.music && "Music bed that dips under your voice", live.finishing.grade && "colour grade"].filter(Boolean).join(" · ")}</span>
          </div>
        )}
      </div>
    </section>
  );
}

// ── Result pieces ───────────────────────────────────────────────────────────

const MAP_COLOURS = { hook: "var(--info)", broll: "var(--emerald-bright)", zoom: "var(--warning)", cut: "var(--error)" };

function EditMapBar({ map }: { map: EditMap }) {
  const d = map.durationSec || 1;
  const pct = (t: number) => `${Math.max(0, Math.min(100, (t / d) * 100))}%`;
  const width = (a: number, b: number) => `${Math.max(0.8, ((b - a) / d) * 100)}%`;
  const summary = `Hook ${map.hook ? "at the start" : "not moved"}, ${map.broll.length} B-roll cutaways, ${map.zooms.length} zooms, ${map.cuts.length} cuts.`;
  return (
    <div className="rounded-[20px] border border-line bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Edit map</p>
        <p className="text-xs text-fg-subtle">0:00 → {fmt(map.durationSec)}</p>
      </div>
      <div className="relative mt-3 h-11 overflow-hidden rounded-[10px] bg-surface-3" role="img" aria-label={summary}>
        {map.hook && <span className="absolute top-1.5 h-8 rounded" style={{ left: pct(map.hook.start), width: width(map.hook.start, map.hook.end), background: MAP_COLOURS.hook }} />}
        {map.broll.map((b, i) => <span key={`b${i}`} className="absolute top-1.5 h-8 rounded" style={{ left: pct(b.start), width: width(b.start, b.end), background: MAP_COLOURS.broll }} />)}
        {map.zooms.map((z, i) => <span key={`z${i}`} className="absolute bottom-1.5 h-2 rounded" style={{ left: pct(z.start), width: width(z.start, z.end), background: MAP_COLOURS.zoom }} />)}
        {map.cuts.map((c, i) => <span key={`c${i}`} className="absolute inset-y-0 w-[2px]" style={{ left: pct(c), background: MAP_COLOURS.cut }} />)}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-3.5 text-xs text-fg-muted">
        {([["Hook", MAP_COLOURS.hook], ["AI B-roll", MAP_COLOURS.broll], ["Zoom", MAP_COLOURS.zoom], ["Cut", MAP_COLOURS.cut]] as const).map(([label, colour]) => (
          <span key={label} className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: colour }} />{label}</span>
        ))}
      </div>
    </div>
  );
}

function Rating({ value, onChange }: { value: "up" | "down" | null; onChange: (v: "up" | "down" | null) => void }) {
  const thumb = (dir: "up" | "down") => (
    <button
      type="button"
      aria-label={dir === "up" ? "Good edit" : "Needs work"}
      aria-pressed={value === dir}
      onClick={() => onChange(value === dir ? null : dir)}
      className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${value === dir ? "border-emerald-bright bg-tint-emerald text-emerald-bright" : "border-line-strong text-fg-muted hover:text-fg"}`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${dir === "down" ? "rotate-180" : ""}`} aria-hidden="true"><path d="M7 10v11H4V10z" /><path d="M7 10l4-8a2 2 0 0 1 2 2v5h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 17.6 21H7" /></svg>
    </button>
  );
  return (
    <div className="flex items-center gap-2 text-sm text-fg-muted">
      <span>{value ? "Thanks — this helps tune the AI." : "How did the AI do?"}</span>
      {thumb("up")}{thumb("down")}
    </div>
  );
}
