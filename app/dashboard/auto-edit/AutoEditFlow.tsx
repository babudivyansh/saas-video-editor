"use client";

// Auto Edit, UI direction "Autopilot": the AI proposes, the user approves once.
//   1. Drop: one drop target, the latest library videos one tap away.
//   2. Plan: the chosen style over the user's own video, every AI step with a
//      picture of what it does and a switch to skip it, the AI's style pick
//      first → one paid click. Pace, format and extras fold away under Fine-tune.
//   3. Edit: the stages as a track, a live feed of what the AI has decided so
//      far (hook, trims, B-roll as it is drawn), polled from GET /api/auto-edit.
//   4. Done: Before/After, an edit map, one-tap fixes (2 credits each,
//      POST /api/auto-edit/tweak), restyle, title, rating, captions, posting.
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
  DEFAULT_AUTO_EDIT_TEMPLATE_ID,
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
import { Stepper } from "./autopilot/Stepper";
import { StartScreen } from "./autopilot/StartScreen";
import { PlanRows } from "./autopilot/PlanRows";
import { StyleThumb } from "./autopilot/StyleThumb";
import { StyleGallery } from "./autopilot/StyleGallery";
import { EditingScreen } from "./autopilot/EditingScreen";
import { MontageScreen, type MontageClip } from "./autopilot/MontageScreen";
import { MONTAGE_FORMATS, montageFormatOf, type MontageFormatId } from "@/lib/auto-edit/montage-formats";
import { Icon, type IconName } from "./autopilot/icons";
import { useStepHistory } from "@/app/hooks/useStepHistory";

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
/** The edit's signature moments, grouped: "Flash cut ×3". */
function movedMoments(moments: { at: number; label: string }[]): { label: string; count: number }[] {
  const out: { label: string; count: number }[] = [];
  for (const m of moments) {
    const hit = out.find((x) => x.label === m.label);
    if (hit) hit.count++;
    else out.push({ label: m.label, count: 1 });
  }
  return out;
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
  meta: { templateId: string; options: AutoEditOptions; live?: Live; inSec?: number; outSec?: number; tweaks?: number; tweakError?: string | null; rating?: "up" | "down" | null; postCopy?: { caption: string; hashtags: string[] } | null; moments?: { at: number; label: string }[] };
  editMap: EditMap | null;
  editorHref: string;
}
interface Source { assetId: string | null; name: string; durationSec: number | null; previewUrl: string | null; state: "uploading" | "processing" | "ready" | "error"; progress: number; error?: string }

const PACES: { id: AutoEditPace; label: string }[] = [{ id: "calm", label: "Calm" }, { id: "balanced", label: "Balanced" }, { id: "fast", label: "Fast" }];
const TWEAKS: { id: string; label: string; icon: IconName }[] = [
  { id: "more_zooms", label: "More zooms", icon: "zooms" }, { id: "calmer", label: "Calmer pace", icon: "calm" }, { id: "bigger_captions", label: "Bigger captions", icon: "big" },
  { id: "different_music", label: "Different music", icon: "music" }, { id: "new_broll", label: "New B-roll", icon: "broll" }, { id: "keep_order", label: "Keep my order", icon: "order" },
];
/** Shown next to the AI's pick when there's no reach data to lead with. */
const FALLBACK_ALTERNATES = ["podcast-clip", "clean-minimal", "story-time", "listicle"];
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
          className={`min-h-9 rounded-full px-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${fill ? "flex-1" : ""} ${value === o.id ? "bg-emerald-bright text-canvas" : "text-fg-muted hover:text-fg"}`}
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

/** The plan's frame of the chosen style over the real video. */
function LivePreview({ styleId, options, previewUrl, title, onShape }: { styleId: string; options: AutoEditOptions; previewUrl: string | null; title: string; onShape?: (landscape: boolean) => void }) {
  const look = styleLook(styleId);
  const L = options.layers;
  const long = options.format === "long";
  return (
    <div className={`relative mx-auto w-full overflow-hidden border border-line-strong bg-surface-3 ${long ? "aspect-video rounded-2xl" : "aspect-[9/16] max-w-[260px] rounded-[26px]"}`}>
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
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-fg-subtle">Your video shows here</div>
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
  // Back/Forward between /auto-edit and ?project= keeps the page mounted, so
  // follow the URL here (initial state only reads it once).
  const urlProject = search.get("project");
  const lastUrlProject = useRef(urlProject);
  useEffect(() => {
    if (urlProject === lastUrlProject.current) return;
    lastUrlProject.current = urlProject;
    setProjectId(urlProject);
    setStatus(null);
  }, [urlProject]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Pick state
  const [picked, setPicked] = useState<PickerAsset | null>(null);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [styleId, setStyleId] = useState<string>(DEFAULT_AUTO_EDIT_TEMPLATE_ID);
  // The style card under the pointer plays its style.
  const [hoverStyle, setHoverStyle] = useState<string | null>(null);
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
  // Whether this server can make animated titles (its switch is hidden otherwise).
  const [animatedText, setAnimatedText] = useState(false);
  const [bulk, setBulk] = useState<PickerAsset[]>([]);
  const [pickerFor, setPickerFor] = useState<"source" | "bulk" | "broll" | "montage">("source");
  // Trend montage (Release 3): several clips cut to the beat in a format.
  const [mode, setMode] = useState<"take" | "montage">(search.get("mode") === "montage" ? "montage" : "take");
  const [montageFormat, setMontageFormat] = useState<MontageFormatId>(MONTAGE_FORMATS[0]!.id);
  const [montageClips, setMontageClips] = useState<MontageClip[]>([]);
  const [montageTitle, setMontageTitle] = useState("");
  const [montageError, setMontageError] = useState<string | null>(null);
  // The user's own B-roll clips (library videos or images), offered to the AI before generating any.
  const [ownBroll, setOwnBroll] = useState<PickerAsset[]>([]);
  // "Fine-tune" (pace, format, extras, notes): folded until opened.
  const [tuneOpen, setTuneOpen] = useState(false);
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
  function openMontagePicker() {
    if (!canUse) { setSoonOpen(true); return; }
    setPickerFor("montage");
    setPickerOpen(true);
  }
  async function startMontage() {
    if (!canUse) { setSoonOpen(true); return; }
    if (!token) return;
    setStarting(true); setMontageError(null);
    try {
      const r = await fetch("/api/auto-edit/montage", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          format: montageFormat,
          assetIds: montageClips.map((c) => c.asset.id),
          labels: montageClips.map((c) => c.label.trim() || null),
          title: montageTitle.trim() || undefined,
        }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setMontageError(typeof b.error === "string" ? b.error : "Couldn't start the montage."); return; }
      setProjectId(b.projectId);
      setStatus(null);
      router.replace(`/dashboard/auto-edit?project=${encodeURIComponent(b.projectId)}`);
    } finally {
      setStarting(false);
    }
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
      .then((b: { reach?: { top?: string[] }; animatedText?: boolean } | null) => {
        setTopReach(b?.reach?.top ?? []);
        setAnimatedText(b?.animatedText === true);
      })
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
    if (!r.ok) { setLoadError(r.status === 404 ? "This Autopilot edit wasn't found." : "Couldn't load this edit. Retrying…"); return; }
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
      .then((b) => {
        if (gone) return;
        setSuggestion({ assetId: suggestAsset, templateId: b?.templateId ?? null, reason: b?.reason ?? null });
        // Autopilot: the AI's pick is the default; the user only overrides it.
        if (b?.templateId) setStyleId(b.templateId);
      });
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
  // The edit's fee, plus what the chosen style's own paid model costs (Behind the Head's cut-out).
  const credits = CREDITS + styleLook(styleId).extraCredits + paidShots * VIDEO_SHOT_CREDITS;
  // The plan's length limit, checked before the paid click (the API enforces it too).
  const maxSec = user?.tier === "free" ? FREE_MAX_SEC : MAX_SEC;
  const tooLong = !!source?.durationSec && source.durationSec > maxSec + 1;
  const canUse4k = tier === "pro" || tier === "studio";
  // Fine-tune's folded summary: what it is set to right now.
  const tuned = [
    `${PACES.find((p) => p.id === options.pace)!.label} pace`,
    format === "long" ? "16:9" : "9:16",
    options.videoShots > 0 && tier !== "free" ? `${options.videoShots} AI video shot${options.videoShots > 1 ? "s" : ""}` : null,
    ownBroll.length ? `${ownBroll.length} own clip${ownBroll.length > 1 ? "s" : ""}` : null,
    options.quality === "4k" ? "4K" : null,
    options.fixLines ? "Slip fix" : null,
    animatedText && !options.animatedText ? "Plain titles" : null,
    brandKitName && options.brandKit ? "Brand kit" : null,
    notes.trim() ? "Note" : null,
  ].filter((x): x is string => Boolean(x));

  // The style column: the AI's pick (or "Let AI choose") up top, three others beside it.
  const pickCardId = suggestedId ?? "auto";
  const alternates = [styleId, ...topReach, ...FALLBACK_ALTERNATES]
    .filter((id, i, all) => id !== pickCardId && id !== "auto" && all.indexOf(id) === i && STYLE_LOOKS.some((s) => s.id === id))
    .slice(0, 3);

  async function start() {
    if (!token) { openAuthModal("login", "Autopilot"); return; }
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
        setStartError({ message: typeof b.error === "string" ? b.error : "Couldn't start Autopilot.", upgrade: r.status === 402 || b.code === "free_limit" || b.code === "length" });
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
    setNextStyle("");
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
  const step = screen === "pick" ? (source ? 1 : 0) : screen === "result" ? 4 : 2;

  // Browser Back: from a run (its own ?project= entry) back to the picker,
  // and from "Here's the plan" back to the empty picker, instead of leaving
  // Autopilot. A started run keeps going and stays in Projects.
  useStepHistory(screen === "pick" ? (source ? 1 : 0) : 1, (target) => {
    if (starting) return false;
    if (target === 0) { setProjectId(null); setStatus(null); clearSource(); setTweakError(null); return; }
    if (!source) return false;
  });
  const heading = batchId ? "Your bulk edit" : screen === "pick" ? (source ? "Here’s the plan" : mode === "montage" ? "Cut your clips into a trending montage" : "Turn your raw take into a finished Reel") : screen === "result" ? "Your video is ready" : screen === "failed" ? "This edit didn't finish" : tweaking || (status?.meta.tweaks && processing) ? "Re-editing your video…" : "Editing your video…";
  const currentStyle = status ? (status.meta.live?.templateId ?? status.meta.templateId) : styleId;
  // A montage has no talking take: no style switching, tweaks or chat revisions.
  const montageResult = montageFormatOf(currentStyle);

  return (
    <main className="w-full px-(--page-gutter) py-7">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-bright">Autopilot</p>
          <h1 className="mt-1.5 text-2xl font-bold text-fg sm:text-[28px]">{heading}</h1>
        </div>
        {!batchId && <Stepper step={step} />}
      </header>

      {loadError && <p role="alert" className="mt-4 text-sm text-warning">{loadError}</p>}

      {batchId && token && <BatchView batchId={batchId} token={token} />}

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPTED_VIDEO_TYPES.join(",")}
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void chooseFile(f); }}
      />

      {!batchId && screen === "pick" && !source && (
        <div role="group" aria-label="What to make" className="mt-5 inline-flex rounded-full border border-line bg-surface-3 p-1">
          {([["take", "Talking take"], ["montage", "Trend montage"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`rounded-full px-4 py-1.5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${mode === id ? "bg-emerald-bright text-canvas" : "text-fg-muted hover:text-fg"}`}>{label}</button>
          ))}
        </div>
      )}

      {!batchId && screen === "pick" && !source && mode === "montage" && (
        <MontageScreen
          formatId={montageFormat}
          onFormat={setMontageFormat}
          clips={montageClips}
          onClips={setMontageClips}
          title={montageTitle}
          onTitle={setMontageTitle}
          onAdd={openMontagePicker}
          onStart={() => void startMontage()}
          starting={starting}
          error={montageError}
        />
      )}

      {!batchId && screen === "pick" && !source && mode === "take" && (
        <StartScreen
          auth={auth}
          onUpload={openUpload}
          onLibrary={openLibrary}
          onFile={(f) => { if (!canUse) { setSoonOpen(true); return; } void chooseFile(f); }}
          onAsset={(a) => { if (!canUse) { setSoonOpen(true); return; } clearSource(); setPicked(a); }}
          maxMinutes={Math.round(maxSec / 60)}
        />
      )}

      {!batchId && screen === "pick" && source && (
        <section className="mt-6 flex flex-wrap items-start gap-6">
          {/* Your video, already wearing the chosen style */}
          <div className="flex w-full flex-col gap-3 sm:w-[260px] sm:shrink-0">
            <LivePreview styleId={styleId} options={runOptions} previewUrl={source.previewUrl} title="Your hook here" onShape={setSourceLandscape} />
            <div className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-fg" title={source.name}>{source.name}</p>
                <p role="status" aria-live="polite" className={`mt-0.5 text-xs ${source.state === "error" ? "text-error" : "text-fg-muted"}`}>
                  {source.state === "uploading" ? `Uploading ${source.progress}%` : source.state === "processing" ? "Processing…" : source.state === "error" ? (source.error ?? "Upload failed") : `${fmt(source.durationSec)} · ${sourceLandscape ? "landscape" : "vertical"}`}
                </p>
                {source.state === "uploading" && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-emerald-bright transition-[width]" style={{ width: `${source.progress}%` }} /></div>
                )}
              </div>
              {source.state === "error" && upload && <Button type="button" size="sm" variant="secondary" onClick={() => queue.retry(upload.id)}>Retry</Button>}
              <button type="button" aria-label="Change video" onClick={clearSource} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-strong text-fg-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-emerald-bright">
                <Icon name="refresh" className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </div>

          {/* The plan */}
          <section aria-labelledby="ae-plan" className="min-w-0 flex-[999_1_440px] rounded-3xl border border-line bg-panel px-4 pb-2 pt-4 sm:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3">
              <h2 id="ae-plan" className="text-base font-semibold text-fg">What the AI will do</h2>
              <p className="text-xs text-fg-subtle">{layersOn} of {AUTO_EDIT_LAYERS.length} steps on · switch off any you don&rsquo;t want</p>
            </div>
            <PlanRows options={runOptions} look={styleLook(styleId)} ownBroll={ownBroll.length} onToggle={toggleLayer} />

            <div className="border-t border-line py-2">
              <button
                type="button"
                aria-expanded={tuneOpen}
                aria-controls="ae-tune"
                onClick={() => setTuneOpen((v) => !v)}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright"
              >
                <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-surface-3 text-fg-muted"><Icon name="sliders" className="h-[18px] w-[18px]" /></span>
                <span className="text-sm font-medium text-fg">Fine-tune</span>
                <span className="min-w-0 flex-1 truncate text-xs text-fg-subtle">{tuned.join(" · ")}</span>
                <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-fg-subtle transition-transform ${tuneOpen ? "rotate-180" : ""}`} />
              </button>
              {tuneOpen && (
                <div id="ae-tune" className="flex flex-col gap-5 px-1 pb-3 pt-3">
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
                  <div className="divide-y divide-line rounded-2xl border border-line bg-surface-2">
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
                    {animatedText && (
                      <OptionRow title="Animated titles" hint="Your opening title and big numbers move. Turn off to keep them as text you can edit by hand.">
                        <Switch label="Animated titles" checked={options.animatedText} onChange={(on) => setOptions((o) => ({ ...o, animatedText: on }))} />
                      </OptionRow>
                    )}
                    <OptionRow title="Fix a slip in my voice" hint="Re-says a clearly wrong word or number in your own voice. The voice copy is deleted right after.">
                      <Switch label="Fix a slip in my voice" checked={options.fixLines} onChange={(on) => setOptions((o) => ({ ...o, fixLines: on }))} />
                    </OptionRow>
                    {brandKitName && (
                      <OptionRow title={`Brand kit · ${brandKitName}`} hint="Your caption style, colour and logo">
                        <Switch label="Use my brand kit" checked={options.brandKit} onChange={(on) => setOptions((o) => ({ ...o, brandKit: on }))} />
                      </OptionRow>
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
                </div>
              )}
            </div>
          </section>

          {/* Style, then the one paid click */}
          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 lg:sticky lg:top-4 lg:max-w-[340px]">
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-semibold text-fg">Style</h2>
              <button type="button" onClick={() => setGalleryOpen(true)} className="flex items-center gap-1.5 rounded text-sm font-semibold text-emerald-bright outline-none hover:underline focus-visible:ring-2 focus-visible:ring-emerald-bright">
                <Icon name="grid" className="h-4 w-4" />All {STYLE_LOOKS.length - 1} styles
              </button>
            </div>
            <button
              type="button"
              aria-pressed={styleId === pickCardId}
              onClick={() => setStyleId(pickCardId)}
              onMouseEnter={() => setHoverStyle(pickCardId)}
              onMouseLeave={() => setHoverStyle(null)}
              className={`flex items-center gap-4 rounded-[20px] border-2 p-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-bright ${styleId === pickCardId ? "border-emerald-bright bg-tint-emerald" : "border-line bg-panel hover:border-line-strong"}`}
            >
              <StyleThumb look={styleLook(pickCardId)} previewUrl={source.previewUrl} play={hoverStyle === pickCardId} className="w-[96px]" />
              <span role="status" aria-live="polite" className="flex min-w-0 flex-col gap-1.5">
                <span className={`self-start rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide ${suggesting ? "animate-pulse bg-surface-3 text-fg-muted" : "bg-emerald-bright text-canvas"}`}>{suggesting ? "LISTENING…" : "AI PICK"}</span>
                <span className="text-base font-bold text-fg">{styleLook(pickCardId).label}</span>
                <span className="text-xs leading-snug text-fg-muted">
                  {suggesting ? "Picking a style for this video…" : suggestionHere?.reason ?? (suggestedId ? styleLook(suggestedId).best : "Decides after it has listened to your video")}
                </span>
              </span>
            </button>
            <div className="grid grid-cols-3 gap-2">
              {alternates.map((id) => {
                const s = styleLook(id);
                const on = styleId === id;
                return (
                  <button key={id} type="button" aria-pressed={on} onClick={() => setStyleId(id)} onMouseEnter={() => setHoverStyle(id)} onMouseLeave={() => setHoverStyle(null)} className={`relative flex flex-col items-center gap-1.5 rounded-2xl border-2 p-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright bg-tint-emerald" : "border-transparent bg-panel hover:border-line-strong"}`}>
                    <StyleThumb look={s} previewUrl={source.previewUrl} play={hoverStyle === id} className="w-full max-w-[84px]" />
                    <span className="line-clamp-1 text-center text-[11px] font-medium text-fg">{s.label}</span>
                    {topReach.includes(id) && <span className="absolute -top-2 right-0 rounded-full border border-emerald-bright bg-surface-2 px-1.5 text-[9px] font-extrabold text-emerald-bright">TOP</span>}
                  </button>
                );
              })}
            </div>

            {canBulk && source.assetId && (
              <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-fg-muted"><span className="font-semibold text-fg">Bulk edit</span> · same plan, up to {BULK_MAX} videos</p>
                  <Button type="button" size="sm" variant="secondary" disabled={bulk.length + 1 >= BULK_MAX} onClick={openBulkPicker}>Add</Button>
                </div>
                {bulk.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {bulk.map((b) => (
                      <li key={b.id} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface-3 py-0.5 pl-2.5 pr-0.5 text-xs text-fg">
                        <span className="max-w-[120px] truncate">{b.name}</span>
                        <button type="button" aria-label={`Remove ${b.name}`} onClick={() => setBulk((x) => x.filter((y) => y.id !== b.id))} className="h-6 w-6 rounded-full text-fg-muted hover:text-fg outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright">×</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tooLong && (
              <p role="alert" className="text-sm text-warning">
                {maxSec === FREE_MAX_SEC
                  ? "On the Free plan Autopilot takes videos up to 1 minute. Upgrade for up to 3 minutes, or pick a shorter video."
                  : "Autopilot takes videos up to 3 minutes. For longer videos, use AutoClip."}{" "}
                {maxSec === FREE_MAX_SEC && <button type="button" onClick={openPlans} className="font-semibold text-emerald-bright underline-offset-2 hover:underline">See plans</button>}
              </p>
            )}
            {startError && (
              <p role="alert" className="text-sm text-error">
                {startError.message}{" "}
                {startError.upgrade && <button type="button" onClick={openPlans} className="font-semibold text-emerald-bright underline-offset-2 hover:underline">See plans</button>}
              </p>
            )}
            <Button type="button" size="lg" onClick={start} loading={starting} disabled={!source.assetId || source.state !== "ready" || tooLong} className="w-full" icon={<Icon name="spark" className="h-4 w-4" strokeWidth={2.2} />}>
              {bulk.length > 0 ? `Edit ${bulk.length + 1} videos` : "Edit it"}
            </Button>
            <p className="flex items-center justify-center gap-2 text-center text-xs text-fg-subtle">
              <Icon name="clock" className="h-3.5 w-3.5" />
              {minutes ? `${minutes} Clip Minute${minutes > 1 ? "s" : ""} + ${credits} credits` : `${credits} credits + Clip Minutes`} · ready in ~3 min
            </p>
          </aside>
        </section>
      )}

      {!batchId && screen === "progress" && (
        <EditingScreen
          stage={status?.stage ?? null}
          progress={status?.progress ?? 0}
          live={status?.meta.live}
          draftUrl={status?.draftUrl ?? null}
          long={status?.meta.options.format === "long"}
          onNewEdit={startOver}
        />
      )}

      {!batchId && screen === "failed" && status && (
        <section className="mt-8 flex max-w-xl items-start gap-4 rounded-3xl border border-error/40 bg-panel p-6">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-error/10 text-error"><Icon name="refresh" className="h-5 w-5" strokeWidth={2} /></span>
          <div>
            <p className="text-base text-fg">{status.failureReason ?? "Something went wrong while editing."}</p>
            <p className="mt-2 text-sm text-fg-muted">You weren&rsquo;t charged for it.</p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Button type="button" onClick={startOver}>Start a new edit</Button>
              <Button type="button" variant="secondary" href={status.editorHref}>Open in editor</Button>
            </div>
          </div>
        </section>
      )}

      {!batchId && screen === "result" && status && (
        <section className="mt-6 flex flex-wrap items-start gap-7">
          <div className="flex min-w-[280px] flex-[0_1_340px] flex-col items-center gap-3">
            <Segmented label="Compare" value={view} options={[{ id: "before", label: "Before" }, { id: "after", label: "After" }]} onChange={setView} />
            <div className={`relative w-full overflow-hidden border border-line-strong bg-surface-3 ${status.meta.options.format === "long" ? "aspect-video rounded-2xl" : "aspect-[9/16] rounded-[28px]"}`}>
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
            <Rating
              value={status.meta.rating ?? null}
              onChange={(rating) => {
                setStatus((s) => (s ? { ...s, meta: { ...s.meta, rating } } : s));
                void patch({ rating });
              }}
            />
          </div>

          <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-5">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-success">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-bright text-canvas"><Icon name="check" className="h-3 w-3" strokeWidth={3} /></span>
                {montageResult ? `${montageResult.label} montage` : `${styleLook(currentStyle).label} · ${PACES.find((p) => p.id === status.meta.options.pace)?.label} pace`}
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
              {status.meta.moments && status.meta.moments.length > 0 && (
                <ul aria-label="What this edit did" className="mt-2 flex flex-wrap gap-1.5">
                  {movedMoments(status.meta.moments).map((m) => (
                    <li key={m.label} className="rounded-full border border-line-strong bg-surface-2 px-2.5 py-0.5 text-xs text-fg">{m.label}{m.count > 1 ? ` ×${m.count}` : ""}</li>
                  ))}
                </ul>
              )}
              <p className="mt-1.5 text-sm text-fg-muted">{fmt(status.meta.inSec)} of footage → {fmt(status.meta.outSec)} finished · {status.meta.options.format === "long" ? "16:9" : "9:16"} · {user?.tier === "free" ? "720p (Free plan)" : status.meta.options.quality === "4k" ? "4K" : "1080p"}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button type="button" size="lg" href={status.videoUrl ?? undefined} disabled={!status.videoUrl} icon={<Icon name="download" className="h-4 w-4" strokeWidth={2.2} />}>Download video</Button>
              <Button type="button" size="lg" variant="secondary" href={status.editorHref} icon={<Icon name="editor" className="h-4 w-4" />}>Open in editor</Button>
              <Button type="button" size="lg" variant="secondary" onClick={startOver}>New edit</Button>
            </div>

            {status.editMap && <EditMapBar map={status.editMap} />}

            {montageResult && (
              <p className="rounded-2xl border border-line bg-panel px-4 py-3 text-sm text-fg-muted">Want a different cut? Open it in the editor to move, trim or relabel any clip, or make a new montage.</p>
            )}

            {!montageResult && (<>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-fg">Quick fixes</h2>
                <p className="text-xs text-fg-subtle">{TWEAK_CREDITS} credits each · about a minute</p>
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {TWEAKS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!!tweaking}
                    onClick={() => void runTweak(t.id)}
                    className="flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-panel px-1.5 py-2 text-center text-xs font-medium text-fg transition-colors outline-none hover:border-emerald-bright/50 hover:bg-tint-emerald disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-bright"
                  >
                    <span className={tweaking === t.id ? "animate-pulse text-emerald-bright" : "text-fg-muted"}><Icon name={t.icon} className="h-6 w-6" strokeWidth={1.7} /></span>
                    {tweaking === t.id ? "Starting…" : t.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h2 className="text-[15px] font-semibold text-fg">Try another style</h2>
              <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
                {STYLE_LOOKS.filter((s) => s.id !== "auto" && s.id !== currentStyle).map((s) => {
                  const on = nextStyle === s.id;
                  return (
                    <button key={s.id} type="button" aria-pressed={on} aria-label={s.label} onClick={() => setNextStyle(on ? "" : s.id)} className={`flex shrink-0 flex-col items-center gap-1.5 rounded-2xl border-2 p-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright bg-tint-emerald" : "border-transparent hover:bg-surface-2"}`}>
                      <StyleThumb look={s} className="w-[64px]" />
                      <span className="max-w-[72px] truncate text-[11px] text-fg-muted">{s.label}</span>
                    </button>
                  );
                })}
              </div>
              {nextStyle && (
                <Button type="button" size="sm" className="mt-2" disabled={!!tweaking} onClick={() => void runTweak("style", nextStyle)}>
                  Re-edit as {styleLook(nextStyle).label} · {TWEAK_CREDITS} credits
                </Button>
              )}
            </div>

            <form onSubmit={(e) => { e.preventDefault(); void revise(); }}>
              <label htmlFor="ae-revise" className="text-[15px] font-semibold text-fg">
                Or say what to change <span className="text-xs font-normal text-fg-subtle">· {TWEAK_CREDITS} credits</span>
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="ae-revise"
                  type="text"
                  value={revision}
                  maxLength={300}
                  onChange={(e) => setRevision(e.target.value)}
                  placeholder="e.g. cut the part about pricing, calmer music, bigger captions"
                  className="h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface-2 px-3.5 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
                />
                <Button type="submit" variant="secondary" disabled={!revision.trim() || revising || !!tweaking}>{revising ? "Reading…" : "Re-edit"}</Button>
              </div>
              {revisionNote && <p className="mt-1.5 text-sm text-emerald-bright">AI: {revisionNote}</p>}
            </form>
            {(tweakError || status.meta.tweakError) && <p role="alert" className="text-sm text-error">{tweakError ?? status.meta.tweakError}</p>}

            <button type="button" onClick={() => void downloadSrt()} className="self-start rounded text-sm font-semibold text-emerald-bright underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-emerald-bright">
              Download captions (.srt)
            </button>
            </>)}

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

      {galleryOpen && (
        <StyleGallery
          open
          onClose={() => setGalleryOpen(false)}
          value={styleId}
          onPick={setStyleId}
          suggestedId={suggestedId}
          topReach={topReach}
          previewUrl={source?.previewUrl ?? null}
        />
      )}

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        accept={pickerFor === "broll" || pickerFor === "montage" ? ["video", "image"] : ["video"]}
        title={pickerFor === "broll" ? "Add your own B-roll" : pickerFor === "montage" ? "Add a clip or photo" : "Pick a video to edit"}
        onSelect={(asset) => {
          setPickerOpen(false);
          if (pickerFor === "montage") {
            setMontageClips((x) => (x.some((y) => y.asset.id === asset.id) ? x : [...x, { asset, label: "" }].slice(0, 20)));
            return;
          }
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
