"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./AuthContext";
import { useModKey } from "./useModKey";
import { useJobPolling } from "./useJobPolling";
import { useReviewPromptTrigger } from "@/app/components/reviews/ReviewPromptProvider";
import { IMAGE_MODELS, DEFAULT_IMAGE_MODEL_ID, getImageModel, resolveImageAspectRatio } from "@/lib/models/imageModels";
import { getEditModel } from "@/lib/models/editModels";
import type { ModelOverrideMap } from "@/lib/model-overrides";
import { useModelOverrides } from "./useModelOverrides";
import type { ImageParam } from "@/lib/models/types";
import { Tooltip } from "@/app/components/ui/Tooltip";
import { Modal } from "@/app/components/ui/Modal";
import { Button } from "@/app/components/ui/Button";
import { ToolWorkspace, ToolBadge, ToolField, CostRow, StageProgress, Segmented } from "@/app/components/tools/ToolWorkspace";
import { AssetPicker } from "@/app/components/assets/AssetPicker";
import type { PickerAsset } from "@/app/components/assets/assetPickerData";
import { ClipThumbnailPicker } from "@/app/components/photo-edit/ClipThumbnailPicker";
import { registerAsset, type AssetRow } from "@/app/dashboard/editor/components/panels/shared/assetData";
import { ListboxSelect, type ListboxOption } from "@/app/components/image-studio/ListboxSelect";
import { ImageSlot, type SlotImage } from "@/app/components/image-studio/ImageSlot";
import { ClipFramePicker, clipLabel, type ClipChoice } from "@/app/components/image-studio/ClipFramePicker";
import { ResultGrid, type ResultImage } from "@/app/components/image-studio/ResultGrid";
import { PromptGallery } from "@/app/components/image-studio/PromptGallery";
import { HistoryStrip, historyLabel, type HistoryItem } from "@/app/components/image-studio/HistoryStrip";
import { SaveStyleModal, type SavedStyle } from "@/app/components/image-studio/SaveStyleModal";
import { downloadFile } from "@/lib/download-file";
import { planTagLabel, tierAtLeast, lowestTier, PLAN_NAME, type TierId } from "@/lib/plans/tiers";
import { useOpenPlans } from "./billing/BillingOverlayContext";
import { brandColors, imageFileName } from "@/lib/image-studio/compose";
import {
  STYLE_PRESETS, THUMBNAIL_PRESETS, THUMBNAIL_RATIOS, MAX_THUMBNAIL_TITLE, MAX_USER_REFERENCES, MAX_IMAGE_VARIATIONS,
  getStylePreset, type PromptTemplate,
} from "@/lib/image-studio/presets";

// Image Studio: the AI Image Generator page. Two modes share one panel:
//   Image      prompt -> 1-4 images, optionally guided by reference images,
//              a style chip, a saved style/character and a brand kit;
//   Thumbnail  a title + a look + (optionally) a frame from one of the
//              user's clips and their face -> click-ready thumbnails that can
//              become the clip's cover in one click.
// Every result lands in Assets, with Edit / Upscale / Remove background (Photo
// Edit), Send to video editor and Use as reference next to it. History comes
// from the server (/api/tools/image-generator/history), so it follows the
// user across devices.

type Mode = "image" | "thumbnail";
type PickerTarget = null | "reference" | "frame" | "face";
interface BrandKitRow { id: string; name: string; logoUrl: string | null; highlightColor: string | null; baseColor: string | null; outlineColor: string | null }
interface Lightbox { images: ResultImage[]; index: number; prompt: string }

function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
function creditLabel(cost: number): string {
  return `${cost} ${cost === 1 ? "credit" : "credits"}`;
}
function priceOf(m: { id: string; creditCost: number }, overrides: ModelOverrideMap): number {
  return overrides[m.id]?.creditCost ?? m.creditCost;
}
/** Whether a signed-in user's plan can use this model. Signed-out visitors see every model unlocked: the sign-in prompt comes first. */
function canUse(m: { allowedTiers: readonly TierId[] }, userTier: TierId | null): boolean {
  return userTier === null || tierAtLeast(userTier, lowestTier(m.allowedTiers));
}
const toSlot = (a: { id: string; url: string; name: string }): SlotImage => ({ id: a.id, url: a.url, name: a.name });
const clip120 = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}…` : s);

/**
 * Save an image to disk. `<a download>` is ignored for cross-origin URLs (the
 * images are on S3), so the image is fetched as a blob for a same-origin
 * download; if that is blocked, the signed download route takes over.
 */
async function saveImage(url: string, name: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch {
    downloadFile(url, name);
  }
}

// ── Icons (decorative: every control that uses one also has text or a name) ──
function IcInfo() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>;
}
function IcSparkle() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z" /><path d="M19 3l.8 2.2L22 6l-2.2.8L19 9l-.8-2.2L16 6l2.2-.8z" /></svg>;
}
function IcChevron({ open }: { open: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;
}
function IcLock() {
  return <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
}
function Spinner() {
  return <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>;
}

function Tag({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "brand" | "warn" }) {
  const cls = tone === "brand" ? "text-brand bg-brand/10" : tone === "warn" ? "text-warning bg-warning/10" : "text-fg-subtle bg-surface-3";
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>{children}</span>;
}

/** A row of toggle chips with one (or no) choice, announced as a group of pressed buttons. */
function ChipGroup<T extends string>({ label, labelId, value, options, onChange, allowNone, noneLabel = "None" }: {
  label: string;
  labelId: string;
  value: T | null;
  options: readonly { id: T; label: string; hint?: string }[];
  onChange: (v: T | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${on ? "border-primary/60 bg-primary/10 text-fg" : "border-line text-fg-muted hover:text-fg"}`;
  return (
    <div className="flex flex-col gap-2">
      <p id={labelId} className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</p>
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
        {allowNone && <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>{noneLabel}</button>}
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(value === o.id && allowNone ? null : o.id)} className={chip(value === o.id)} title={o.hint}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ImageGeneratorTool() {
  const { user, token, openAuthModal, refreshUser } = useAuth();
  const router = useRouter();
  const modKey = useModKey();
  const job = useJobPolling({ toolSlug: "image-generator", token });
  const fireReviewPrompt = useReviewPromptTrigger();
  const openPlans = useOpenPlans();
  const overrides = useModelOverrides();
  const headers = useMemo(() => authHeaders(token), [token]);

  // ── Panel state ─────────────────────────────────────────────────────────
  const [mode, setMode] = useState<Mode>("image");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(DEFAULT_IMAGE_MODEL_ID);
  const [ratio, setRatio] = useState("9:16");
  const [variations, setVariations] = useState(1);
  const [stylePreset, setStylePreset] = useState<string | null>(null);
  const [savedStyleId, setSavedStyleId] = useState<string | null>(null);
  const [brandKitId, setBrandKitId] = useState<string | null>(null);
  const [useBrandLogo, setUseBrandLogo] = useState(false);
  const [refs, setRefs] = useState<SlotImage[]>([]);
  const [negativePrompt, setNegativePrompt] = useState("");
  const [seed, setSeed] = useState("");
  const [guidanceScale, setGuidanceScale] = useState("");
  const [steps, setSteps] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  // Thumbnail Studio
  const [title, setTitle] = useState("");
  const [thumbPreset, setThumbPreset] = useState<string | null>("reaction");
  const [clip, setClip] = useState<ClipChoice | null>(null);
  const [frame, setFrame] = useState<SlotImage | null>(null);
  const [face, setFace] = useState<SlotImage | null>(null);

  // ── Data and results ────────────────────────────────────────────────────
  const [brandKits, setBrandKits] = useState<BrandKitRow[]>([]);
  const [savedStyles, setSavedStyles] = useState<SavedStyle[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [results, setResults] = useState<ResultImage[]>([]);
  const [resultMeta, setResultMeta] = useState<{ prompt: string; ratio: string; clip: ClipChoice | null }>({ prompt: "", ratio: "1:1", clip: null });
  const [lightbox, setLightbox] = useState<Lightbox | null>(null);
  const [picker, setPicker] = useState<PickerTarget>(null);
  const [clipPickerOpen, setClipPickerOpen] = useState(false);
  const [thumbPickerAssetId, setThumbPickerAssetId] = useState<string | null>(null);
  const [saveStyleOpen, setSaveStyleOpen] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendingIndex, setSendingIndex] = useState<number | null>(null);

  const submittingRef = useRef(false);
  const handledJob = useRef<string | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const generating = job.status === "processing";

  // ── Derived ─────────────────────────────────────────────────────────────
  const modelEntry = getImageModel(model);
  const editEntry = getEditModel(modelEntry.editModelId);
  const supports = useCallback((p: ImageParam) => modelEntry.supportedParameters.includes(p), [modelEntry]);
  const savedStyle = savedStyles.find((s) => s.id === savedStyleId) ?? null;
  const brandKit = brandKits.find((k) => k.id === brandKitId) ?? null;
  const thumbnail = mode === "thumbnail";
  const imageCount =
    refs.length
    + (thumbnail && (clip || frame) ? 1 : 0)
    + (thumbnail && face ? 1 : 0)
    + Math.min(3, savedStyle?.referenceAssetIds.length ?? 0)
    + (brandKit?.logoUrl && useBrandLogo ? 1 : 0);
  const usesImages = imageCount > 0;
  const refsUnsupported = usesImages && !editEntry;
  const tooManyImages = !!editEntry && imageCount > editEntry.maxImages;
  const ratioOptions = useMemo(() => {
    const own = modelEntry.aspectRatios ?? [];
    return thumbnail ? own.filter((r) => (THUMBNAIL_RATIOS as readonly string[]).includes(r)) : [...own];
  }, [modelEntry, thumbnail]);
  const effectiveRatio = (thumbnail
    ? (ratioOptions.includes(ratio) ? ratio : ratioOptions[0])
    : resolveImageAspectRatio(modelEntry, ratio)) ?? ratio;
  const perImage = overrides[modelEntry.id]?.creditCost ?? Math.max(modelEntry.creditCost, usesImages && editEntry ? editEntry.creditCost : 0);
  const price = perImage * variations;
  const canSubmit = !generating && !refsUnsupported && !tooManyImages && (thumbnail ? !!(prompt.trim() || title.trim() || clip || frame || face) : !!prompt.trim());

  // ── Loading the user's kits, styles and history ─────────────────────────
  const loadHistory = useCallback(async (cursor?: string) => {
    if (!token) return;
    const res = await fetch(`/api/tools/image-generator/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { headers, credentials: "include" });
    if (!res.ok) return;
    const data = await res.json() as { items: HistoryItem[]; nextCursor: string | null };
    setHistory((prev) => (cursor ? [...prev, ...data.items] : data.items));
    setHistoryCursor(data.nextCursor);
  }, [token, headers]);

  useEffect(() => {
    if (!user || !token) return;
    let cancelled = false;
    void loadHistory();
    fetch("/api/brand-kits", { headers, credentials: "include" })
      .then((r) => (r.ok ? r.json() : { kits: [] }))
      .then((d: { kits?: BrandKitRow[] }) => { if (!cancelled) setBrandKits(d.kits ?? []); })
      .catch(() => {});
    fetch("/api/tools/image-generator/styles", { headers, credentials: "include" })
      .then((r) => (r.ok ? r.json() : { styles: [] }))
      .then((d: { styles?: SavedStyle[] }) => { if (!cancelled) setSavedStyles(d.styles ?? []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, token, headers, loadHistory]);

  const fetchAsset = useCallback(async (id: string): Promise<SlotImage | null> => {
    const res = await fetch(`/api/assets/${encodeURIComponent(id)}`, { headers, credentials: "include" });
    if (!res.ok) return null;
    const data = await res.json() as { asset?: { id: string; url: string; name: string; kind: string } };
    return data.asset?.kind === "image" ? toSlot(data.asset) : null;
  }, [headers]);

  // ── Actions ─────────────────────────────────────────────────────────────
  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setError(null);
    // Thumbnails: several to choose from by default; images: one.
    setVariations(next === "thumbnail" ? 4 : 1);
    if (next === "thumbnail" && !(THUMBNAIL_RATIOS as readonly string[]).includes(ratio)) setRatio("16:9");
  }

  function pickModel(id: string) {
    const m = getImageModel(id);
    if (!canUse(m, user?.tier ?? null)) { openPlans(); return; }
    setModel(id);
  }

  function onPickAsset(a: PickerAsset) {
    const slot = toSlot(a);
    if (picker === "frame") { setFrame(slot); setClip(null); }
    else if (picker === "face") setFace(slot);
    else if (picker === "reference") setRefs((r) => (r.some((x) => x.id === slot.id) || r.length >= MAX_USER_REFERENCES ? r : [...r, slot]));
    setPicker(null);
  }

  function applyTemplate(t: PromptTemplate) {
    setMode("image");
    setVariations(1);
    setPrompt(t.prompt);
    setRatio(t.ratio);
    setStylePreset(t.styleId ?? null);
    promptRef.current?.focus();
  }

  async function enhancePrompt() {
    if (!user || !token) { openAuthModal("login", "AI Image Generator"); return; }
    if (!prompt.trim() || enhancing) return;
    setEnhancing(true);
    setError(null);
    try {
      const res = await fetch("/api/tools/enhance-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Enhancement failed");
      setPrompt(data.prompt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enhancement failed");
    } finally {
      setEnhancing(false);
    }
  }

  const generate = useCallback(async () => {
    if (!user || !token) { openAuthModal("login", "AI Image Generator"); return; }
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setNotice(null);
    const idempotencyKey = crypto.randomUUID();
    const sentPrompt = prompt.trim();
    setResultMeta({ prompt: thumbnail ? (title.trim() || sentPrompt || "thumbnail") : sentPrompt, ratio: effectiveRatio, clip: thumbnail ? clip : null });
    try {
      await job.start(async () => {
        const res = await fetch("/api/tools/image-generator", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify({
            mode,
            prompt: sentPrompt,
            model,
            ratio: effectiveRatio,
            variations,
            stylePreset: stylePreset ?? undefined,
            styleId: savedStyleId ?? undefined,
            brandKitId: brandKitId ?? undefined,
            useBrandLogo: brandKitId ? useBrandLogo : undefined,
            referenceAssetIds: refs.length ? refs.map((r) => r.id) : undefined,
            thumbnailTitle: thumbnail ? title.trim() || undefined : undefined,
            thumbnailPreset: thumbnail ? thumbPreset ?? undefined : undefined,
            clipId: thumbnail && clip ? clip.id : undefined,
            frameAssetId: thumbnail && !clip && frame ? frame.id : undefined,
            faceAssetId: thumbnail && face ? face.id : undefined,
            negativePrompt: !usesImages && supports("negativePrompt") && negativePrompt.trim() ? negativePrompt.trim() : undefined,
            seed: !usesImages && supports("seed") && seed.trim() ? Number(seed) : undefined,
            guidanceScale: supports("guidanceScale") && guidanceScale.trim() ? Number(guidanceScale) : undefined,
            steps: supports("steps") && steps.trim() ? Number(steps) : undefined,
            idempotencyKey,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 403 && data.requiredTier) openPlans();
          throw new Error(data.error || "Generation failed");
        }
        return data as { jobId: string };
      });
    } finally {
      submittingRef.current = false;
    }
  }, [user, token, openAuthModal, canSubmit, prompt, thumbnail, title, effectiveRatio, clip, job, headers, mode, model, variations, stylePreset, savedStyleId, brandKitId, useBrandLogo, refs, thumbPreset, frame, face, usesImages, supports, negativePrompt, seed, guidanceScale, steps, openPlans]);

  // A finished job: show its images, refresh the balance and the history.
  useEffect(() => {
    if (job.status !== "done" || !job.jobId || handledJob.current === job.jobId) return;
    handledJob.current = job.jobId;
    fireReviewPrompt("tool_generation_complete", { featureHint: "ai_tools" }).catch(() => { /* non-critical */ });
    const meta = job.meta as { imageUrl?: string; images?: ResultImage[] } | null;
    const images = meta?.images?.length ? meta.images : meta?.imageUrl ? [{ url: meta.imageUrl, assetId: null }] : [];
    if (!images.length) return;
    setResults(images);
    setNotice(`${images.length === 1 ? "Your image is" : `${images.length} images are`} ready and saved to your Assets.`);
    refreshUser();
    void loadHistory();
  }, [job.status, job.jobId, job.meta, fireReviewPrompt, refreshUser, loadHistory]);

  async function remix(item: HistoryItem) {
    const s = item.settings;
    setError(null);
    setMode(s.mode);
    setPrompt(s.prompt);
    // A model this plan can't use (an older plan, or Remix of a demo) keeps the current one.
    if (s.model && IMAGE_MODELS.some((m) => m.id === s.model) && canUse(getImageModel(s.model), user?.tier ?? null)) setModel(s.model);
    if (s.ratio) setRatio(s.ratio);
    setVariations(Math.max(1, Math.min(MAX_IMAGE_VARIATIONS, item.images.length)));
    setStylePreset(getStylePreset(s.stylePreset)?.id ?? null);
    setSavedStyleId(s.styleId && savedStyles.some((x) => x.id === s.styleId) ? s.styleId : null);
    setBrandKitId(s.brandKitId && brandKits.some((k) => k.id === s.brandKitId) ? s.brandKitId : null);
    setUseBrandLogo(s.useBrandLogo);
    setNegativePrompt(s.negativePrompt ?? "");
    setSeed("");
    setTitle(s.thumbnailTitle ?? "");
    setThumbPreset(s.thumbnailPreset ?? null);
    setClip(s.clipId ? { id: s.clipId, title: "Clip from an earlier thumbnail", index: 0, projectTitle: null, aspectRatio: null, thumbnailUrl: null } : null);
    const [frameImg, faceImg, ...refImgs] = await Promise.all([
      s.frameAssetId && !s.clipId ? fetchAsset(s.frameAssetId) : Promise.resolve(null),
      s.faceAssetId ? fetchAsset(s.faceAssetId) : Promise.resolve(null),
      ...s.referenceAssetIds.map((id) => fetchAsset(id)),
    ]);
    setFrame(frameImg);
    setFace(faceImg);
    setRefs(refImgs.filter((x): x is SlotImage => !!x));
    setNotice(`Settings from "${historyLabel(s)}" loaded. Press Generate for a new take.`);
    promptRef.current?.focus();
  }

  async function sendToEditor(im: ResultImage, index: number) {
    if (!im.assetId || sendingIndex !== null) return;
    setSendingIndex(index);
    setError(null);
    try {
      const res = await fetch("/api/tools/photo-edit/to-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ assetId: im.assetId }),
      });
      const data = await res.json() as { editorProjectId?: string; asset?: AssetRow; error?: string };
      if (!res.ok || !data.editorProjectId) throw new Error(data.error || "The editor project wasn't created.");
      // The editor's media cache only learns of assets it fetched itself.
      if (data.asset) registerAsset(data.asset);
      router.push(`/dashboard/editor?projectId=${data.editorProjectId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The editor project wasn't created.");
      setSendingIndex(null);
    }
  }

  async function setThumbnail(im: ResultImage) {
    if (!im.assetId) return;
    const target = resultMeta.clip;
    if (!target) { setThumbPickerAssetId(im.assetId); return; }
    setError(null);
    try {
      const res = await fetch("/api/tools/photo-edit/set-thumbnail", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        credentials: "include",
        body: JSON.stringify({ assetId: im.assetId, clipId: target.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The cover wasn't changed.");
      setNotice(`${clipLabel(target)} now uses this thumbnail as its cover.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The cover wasn't changed.");
    }
  }

  async function deleteStyle(id: string) {
    const res = await fetch(`/api/tools/image-generator/styles/${encodeURIComponent(id)}`, { method: "DELETE", headers, credentials: "include" });
    if (res.ok || res.status === 404) {
      setSavedStyles((s) => s.filter((x) => x.id !== id));
      if (savedStyleId === id) setSavedStyleId(null);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void generate(); }
  }

  const fileName = (index: number, total: number) => imageFileName(resultMeta.prompt, "png", total > 1 ? index : undefined);
  const altFor = (index: number, total: number, text: string) =>
    `${thumbnail ? "Thumbnail" : "Image"}${total > 1 ? ` ${index + 1} of ${total}` : ""}: ${clip120(text || "generated image")}`;

  // ── Options for the pickers ─────────────────────────────────────────────
  const userTier = user?.tier ?? null;
  const modelOptions: ListboxOption<string>[] = IMAGE_MODELS.filter((m) => overrides[m.id]?.enabled !== false).map((m) => {
    const locked = !canUse(m, userTier);
    const noRefs = usesImages && !m.editModelId;
    const cost = priceOf(m, overrides);
    return {
      value: m.id,
      label: m.displayName,
      locked,
      description: [
        locked ? `Needs the ${PLAN_NAME[lowestTier(m.allowedTiers)]} plan or higher; choosing it shows the plans.` : `Available on ${planTagLabel(m.allowedTiers)}.`,
        `${creditLabel(cost)} per image.`,
        noRefs ? "Can't use reference images." : "",
      ].filter(Boolean).join(" "),
      meta: (
        <span className="flex items-center gap-1">
          {noRefs && <Tag tone="warn">No images</Tag>}
          <Tag tone={locked ? "muted" : "brand"}>{locked && <IcLock />}{planTagLabel(m.allowedTiers)}</Tag>
          <Tag>{creditLabel(cost)}</Tag>
        </span>
      ),
    };
  });
  const ratioListOptions: ListboxOption<string>[] = ratioOptions.map((r) => ({ value: r, label: r }));
  const brandOptions: ListboxOption<string>[] = [
    { value: "", label: "No brand kit" },
    ...brandKits.map((k) => ({
      value: k.id,
      label: k.name,
      meta: (
        <span className="flex items-center gap-1" aria-hidden="true">
          {brandColors(k).map((c) => <span key={c} className="h-3 w-3 rounded-full border border-line" style={{ background: c }} />)}
        </span>
      ),
    })),
  ];
  const styleCandidates = [...(face ? [face] : []), ...refs];

  const label = "text-[11px] font-semibold uppercase tracking-wide text-fg-subtle";
  const inputCls = "w-full rounded-xl border border-line bg-surface-1 px-3.5 py-2.5 text-[13px] text-fg outline-none transition placeholder:text-fg-subtle focus:border-primary/60 focus:ring-2 focus:ring-primary/25";

  return (
    <>
      {lightbox && (
        <Modal open onClose={() => setLightbox(null)} bare ariaLabel="Generated image" maxWidth="max-w-3xl" panelClassName="!bg-transparent !border-transparent !shadow-none">
          <div className="relative w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={lightbox.images[lightbox.index].url} alt={altFor(lightbox.index, lightbox.images.length, lightbox.prompt)} className="w-full rounded-2xl shadow-2xl" />
            <div className="absolute right-3 top-3 flex gap-2">
              <button
                type="button"
                onClick={() => void saveImage(lightbox.images[lightbox.index].url, imageFileName(lightbox.prompt, "png", lightbox.images.length > 1 ? lightbox.index : undefined))}
                aria-label="Download image"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Close"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
            {lightbox.images.length > 1 && (
              <div className="mt-3 flex items-center justify-center gap-3">
                <button type="button" onClick={() => setLightbox((l) => l && { ...l, index: (l.index - 1 + l.images.length) % l.images.length })}
                        className="rounded-full bg-black/60 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-black/80">Previous</button>
                <span className="text-[12px] text-white/80" aria-live="polite">{lightbox.index + 1} / {lightbox.images.length}</span>
                <button type="button" onClick={() => setLightbox((l) => l && { ...l, index: (l.index + 1) % l.images.length })}
                        className="rounded-full bg-black/60 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-black/80">Next</button>
              </div>
            )}
            <p className="mt-3 line-clamp-2 text-[12px] text-white/70">{lightbox.prompt}</p>
          </div>
        </Modal>
      )}

      <AssetPicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        accept={["image"]}
        onSelect={onPickAsset}
        title={picker === "face" ? "Choose a photo of your face" : picker === "frame" ? "Choose an image as the video frame" : "Choose a reference image"}
      />
      <ClipFramePicker open={clipPickerOpen} onClose={() => setClipPickerOpen(false)} onSelect={(c) => { setClip(c); setFrame(null); }} headers={headers} />
      {thumbPickerAssetId && (
        <ClipThumbnailPicker open onClose={() => setThumbPickerAssetId(null)} assetId={thumbPickerAssetId} headers={headers} />
      )}
      <SaveStyleModal
        open={saveStyleOpen}
        onClose={() => setSaveStyleOpen(false)}
        onSaved={(s) => { setSavedStyles((prev) => [s, ...prev]); setSavedStyleId(s.id); setNotice(`Saved "${s.name}". It's selected below.`); }}
        initialPrompt={getStylePreset(stylePreset)?.prompt ?? ""}
        candidates={styleCandidates}
        headers={headers}
      />

      <ToolWorkspace
        title={thumbnail ? "Thumbnail Studio" : "AI Image Generator"}
        icon="image"
        badges={<ToolBadge>{creditLabel(price)}</ToolBadge>}
        description={thumbnail
          ? "Turn a clip and a title into thumbnails people click. Add your face so it looks like you."
          : "Describe a picture and the AI draws it. Add your own images to guide it."}
        controls={
          <>
            <Segmented<Mode> label="What to make" value={mode} onChange={switchMode} options={[["image", "Image"], ["thumbnail", "Thumbnail"]]} />

            {thumbnail && (
              <>
                <ToolField label="Title on the thumbnail" hint={<span className="tabular-nums">{title.length} / {MAX_THUMBNAIL_TITLE}</span>}>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={onKeyDown}
                    maxLength={MAX_THUMBNAIL_TITLE}
                    placeholder="e.g. I tried this for 30 days"
                    aria-label="Title on the thumbnail"
                    className={inputCls}
                  />
                </ToolField>
                <div className="flex flex-col gap-2">
                  <p className={label}>Video frame and face</p>
                  <div className="flex flex-wrap items-start gap-4">
                    <div className="flex flex-col items-start gap-1.5">
                      {clip ? (
                        <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-1 p-1.5 pr-2">
                          {clip.thumbnailUrl
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={clip.thumbnailUrl} alt="" className="h-12 w-9 rounded-md object-cover" />
                            : <span className="flex h-12 w-9 items-center justify-center rounded-md bg-surface-3 text-[10px] text-fg-subtle">Clip</span>}
                          <span className="max-w-[9rem] truncate text-[12px] font-semibold text-fg">{clipLabel(clip)}</span>
                          <button type="button" onClick={() => setClip(null)} aria-label={`Remove ${clipLabel(clip)}`} className="rounded-md px-1.5 text-[12px] text-fg-muted hover:text-fg">✕</button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <ImageSlot image={frame} onAdd={() => (user ? setPicker("frame") : openAuthModal("login", "Thumbnail Studio"))} onRemove={() => setFrame(null)} addLabel="Use an image from Assets as the video frame" removeLabel="Remove video frame" />
                          {!frame && (
                            <Button type="button" size="sm" variant="secondary" onClick={() => (user ? setClipPickerOpen(true) : openAuthModal("login", "Thumbnail Studio"))}>Choose a clip</Button>
                          )}
                        </div>
                      )}
                      <span className="text-[11px] text-fg-subtle">Frame</span>
                    </div>
                    <div className="flex flex-col items-start gap-1.5">
                      <ImageSlot image={face} onAdd={() => (user ? setPicker("face") : openAuthModal("login", "Thumbnail Studio"))} onRemove={() => setFace(null)} addLabel="Add a photo of your face" removeLabel="Remove face photo" />
                      <span className="text-[11px] text-fg-subtle">Your face</span>
                    </div>
                  </div>
                </div>
                <ChipGroup label="Look" labelId="ig-look-label" value={thumbPreset} onChange={setThumbPreset} allowNone noneLabel="Any"
                           options={THUMBNAIL_PRESETS.map((p) => ({ id: p.id, label: p.label, hint: p.hint }))} />
              </>
            )}

            <ToolField
              label={thumbnail ? "Describe it (optional)" : "Prompt"}
              hint={
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  {prompt.length.toLocaleString()} / 2,000
                  <Tooltip content="Be specific: subject, style, lighting and mood all help. Any language works, including Hindi. Enhance turns a short idea into a detailed prompt.">
                    <button type="button" className="cursor-help text-fg-subtle" aria-label="Prompt tips"><IcInfo /></button>
                  </Tooltip>
                </span>
              }
            >
              <div className="relative">
                <textarea
                  ref={promptRef}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder={thumbnail ? "What's the video about? e.g. a budget travel vlog in Goa" : "Describe the image you want to create… (English, हिंदी or any language)"}
                  aria-label={thumbnail ? "Describe the thumbnail" : "Prompt"}
                  rows={thumbnail ? 3 : 5}
                  maxLength={2000}
                  className="w-full resize-none rounded-xl border border-line bg-surface-1 px-3.5 py-3 pb-11 text-[13.5px] leading-relaxed text-fg outline-none transition placeholder:text-fg-subtle focus:border-primary/60 focus:ring-2 focus:ring-primary/25"
                />
                <button
                  type="button"
                  onClick={enhancePrompt}
                  disabled={!prompt.trim() || enhancing}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[12px] font-semibold text-fg-muted transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {enhancing ? <Spinner /> : <IcSparkle />}
                  Enhance prompt
                </button>
              </div>
            </ToolField>

            <div className="flex flex-col gap-3">
              <div>
                <p id="ig-model-label" className={`mb-1.5 ${label}`}>Model</p>
                <ListboxSelect
                  labelId="ig-model-label"
                  value={model}
                  options={modelOptions}
                  onChange={pickModel}
                  searchable
                  minWidth="18rem"
                  renderValue={(o) => (
                    <>
                      <span className="flex-1 truncate">{o?.label ?? modelEntry.displayName}</span>
                      <Tag>{creditLabel(perImage)}</Tag>
                    </>
                  )}
                />
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {ratioListOptions.length > 0 && (
                  <div className="w-28">
                    <p id="ig-ratio-label" className={`mb-1.5 ${label}`}>Shape</p>
                    <ListboxSelect labelId="ig-ratio-label" value={effectiveRatio} options={ratioListOptions} onChange={setRatio} />
                  </div>
                )}
                <div className="flex flex-col">
                  <p id="ig-count-label" className={`mb-1.5 ${label}`}>How many</p>
                  <div role="radiogroup" aria-labelledby="ig-count-label" className="inline-flex w-fit rounded-xl border border-line bg-surface-1 p-1">
                    {Array.from({ length: MAX_IMAGE_VARIATIONS }, (_, i) => i + 1).map((n) => (
                      <button key={n} type="button" role="radio" aria-checked={variations === n} onClick={() => setVariations(n)}
                              className={`min-w-[2.5rem] rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${variations === n ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg"}`}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <ChipGroup label="Style" labelId="ig-style-label" value={stylePreset} onChange={setStylePreset} allowNone
                       options={STYLE_PRESETS.map((s) => ({ id: s.id, label: s.label }))} />

            {user && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <p id="ig-mystyles-label" className={label}>My styles &amp; characters</p>
                  <button type="button" onClick={() => setSaveStyleOpen(true)} className="text-[12px] font-semibold text-brand hover:underline">Save current as style</button>
                </div>
                {savedStyles.length ? (
                  <div role="group" aria-labelledby="ig-mystyles-label" className="flex flex-wrap gap-1.5">
                    {savedStyles.map((s) => (
                      <span key={s.id} className={`inline-flex items-center rounded-full border text-[12px] font-semibold ${savedStyleId === s.id ? "border-primary/60 bg-primary/10 text-fg" : "border-line text-fg-muted"}`}>
                        <button type="button" aria-pressed={savedStyleId === s.id} onClick={() => setSavedStyleId(savedStyleId === s.id ? null : s.id)}
                                className="rounded-l-full py-1.5 pl-3 pr-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                          {s.name}{s.referenceAssetIds.length ? ` · ${s.referenceAssetIds.length} img` : ""}
                        </button>
                        <button type="button" onClick={() => void deleteStyle(s.id)} aria-label={`Delete style ${s.name}`}
                                className="rounded-r-full py-1.5 pl-1 pr-2.5 text-fg-subtle hover:text-error focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">✕</button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-fg-subtle">Save a look (and a face) once, reuse it on every image.</p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <p id="ig-refs-label" className={label}>{thumbnail ? "Extra images (optional)" : "Reference images (optional)"}</p>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby="ig-refs-label">
                {refs.map((r) => (
                  <ImageSlot key={r.id} image={r} onAdd={() => {}} onRemove={() => setRefs((x) => x.filter((y) => y.id !== r.id))} addLabel="" removeLabel={`Remove reference ${r.name}`} size="sm" />
                ))}
                {refs.length < MAX_USER_REFERENCES && (
                  <ImageSlot image={null} onAdd={() => (user ? setPicker("reference") : openAuthModal("login", "AI Image Generator"))} onRemove={() => {}} addLabel="Add a reference image" removeLabel="" size="sm" />
                )}
              </div>
              <p className="text-[11.5px] text-fg-subtle">A product, a pose or a look to follow. Uploads are saved to your Assets.</p>
            </div>

            {brandKits.length > 0 && (
              <div className="flex flex-col gap-2">
                <p id="ig-brand-label" className={label}>Brand kit</p>
                <ListboxSelect labelId="ig-brand-label" value={brandKitId ?? ""} options={brandOptions} onChange={(v) => setBrandKitId(v || null)} />
                {brandKit?.logoUrl && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-fg-muted">
                    <input type="checkbox" checked={useBrandLogo} onChange={(e) => setUseBrandLogo(e.target.checked)} className="h-4 w-4 accent-[var(--emerald-brand)]" />
                    Add my logo to the image
                  </label>
                )}
              </div>
            )}

            {refsUnsupported && (
              <div role="alert" className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-[12.5px] text-fg">
                <span>{modelEntry.displayName} can&apos;t use images. Remove them, or switch to a model that can.</span>
                <Button type="button" size="sm" variant="secondary" onClick={() => setModel(DEFAULT_IMAGE_MODEL_ID)}>Switch to {getImageModel(DEFAULT_IMAGE_MODEL_ID).displayName}</Button>
              </div>
            )}
            {tooManyImages && editEntry && (
              <p role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-[12.5px] text-fg">
                {modelEntry.displayName} can use {editEntry.maxImages} image{editEntry.maxImages === 1 ? "" : "s"} at once; this has {imageCount}. Remove some, or pick Seedream, GPT Image or Nano Banana (up to 6).
              </p>
            )}

            {!usesImages && (supports("negativePrompt") || supports("seed") || supports("guidanceScale") || supports("steps")) && (
              <div>
                <button type="button" onClick={() => setShowAdvanced((a) => !a)} aria-expanded={showAdvanced} aria-controls="ig-advanced"
                        className="flex items-center gap-1 text-[12px] font-semibold text-fg-muted hover:text-fg">
                  Advanced <IcChevron open={showAdvanced} />
                </button>
                {showAdvanced && (
                  <div id="ig-advanced" className="mt-2 flex flex-col gap-3">
                    {supports("negativePrompt") && (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-fg-subtle">Avoid</span>
                        <input value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} placeholder="Things to keep out of the image…" className={inputCls} />
                      </label>
                    )}
                    <div className="flex gap-3">
                      {supports("seed") && (
                        <label className="flex-1">
                          <span className="mb-1 block text-[11px] text-fg-subtle">Seed</span>
                          <input type="number" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="Random"
                                 className="w-full rounded-lg border border-line bg-surface-1 px-2.5 py-1.5 text-[12.5px] text-fg outline-none focus:border-primary/60" />
                        </label>
                      )}
                      {supports("guidanceScale") && (
                        <label className="flex-1">
                          <span className="mb-1 block text-[11px] text-fg-subtle">Guidance</span>
                          <input type="number" value={guidanceScale} onChange={(e) => setGuidanceScale(e.target.value)} placeholder="Default"
                                 className="w-full rounded-lg border border-line bg-surface-1 px-2.5 py-1.5 text-[12.5px] text-fg outline-none focus:border-primary/60" />
                        </label>
                      )}
                      {supports("steps") && (
                        <label className="flex-1">
                          <span className="mb-1 block text-[11px] text-fg-subtle">Steps</span>
                          <input type="number" value={steps} onChange={(e) => setSteps(e.target.value)} placeholder="Default"
                                 className="w-full rounded-lg border border-line bg-surface-1 px-2.5 py-1.5 text-[12.5px] text-fg outline-none focus:border-primary/60" />
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        }
        footer={
          <>
            {error && <p role="alert" className="text-[12px] text-error">{error}</p>}
            {job.status === "error" && job.error && <p role="alert" className="text-[12px] text-error">{job.error}</p>}
            {job.status === "cancelled" && <p role="status" className="text-[12px] text-fg-subtle">Cancelled. Your credits were refunded.</p>}
            <CostRow right={user ? `You have ${user.credits.toLocaleString()}` : undefined}>
              {modelEntry.displayName} · {variations > 1 ? `${variations} × ${creditLabel(perImage)} = ` : ""}<span className="font-semibold text-fg">{creditLabel(price)}</span>
            </CostRow>
            <Button type="button" className="w-full" onClick={() => void generate()} disabled={!canSubmit} loading={generating}>
              {generating
                ? "Generating…"
                : <>{thumbnail ? `Make ${variations > 1 ? `${variations} thumbnails` : "thumbnail"}` : `Generate ${variations > 1 ? `${variations} images` : "image"}`} <kbd className="ml-1 hidden rounded bg-black/15 px-1.5 py-0.5 text-[11px] font-semibold sm:inline-block">{modKey}+Enter</kbd></>}
            </Button>
            {!user && <p className="text-center text-[12px] text-fg-subtle">You&apos;ll be asked to sign in to generate.</p>}
          </>
        }
        stageActions={
          results.length > 0 && !generating ? (
            <Button type="button" size="sm" variant="secondary" onClick={() => void generate()} disabled={!canSubmit}>Run again</Button>
          ) : undefined
        }
        stage={
          <div className="flex flex-1 flex-col gap-3">
            <p role="status" aria-live="polite" className="sr-only">{generating ? `Generating with ${modelEntry.displayName}` : notice ?? ""}</p>
            {generating ? (
              <StageProgress label={`Generating ${variations > 1 ? `${variations} images ` : ""}with ${modelEntry.displayName}…`} progress={job.progress} onCancel={() => void job.cancel()} cancelLabel="Cancel" />
            ) : results.length ? (
              <>
                <ResultGrid
                  images={results}
                  ratio={resultMeta.ratio}
                  altFor={(i) => altFor(i, results.length, resultMeta.prompt)}
                  actions={{
                    onOpen: (i) => setLightbox({ images: results, index: i, prompt: resultMeta.prompt }),
                    onDownload: (i) => void saveImage(results[i].url, fileName(i, results.length)),
                    onUseAsReference: (i) => {
                      const im = results[i];
                      if (!im.assetId) return;
                      setRefs((r) => (r.some((x) => x.id === im.assetId) || r.length >= MAX_USER_REFERENCES ? r : [...r, { id: im.assetId!, url: im.url, name: fileName(i, results.length) }]));
                      setNotice("Added as a reference image.");
                    },
                    onSendToEditor: (i) => void sendToEditor(results[i], i),
                    onSetThumbnail: (i) => void setThumbnail(results[i]),
                    thumbnailLabel: resultMeta.clip ? `Set as cover of ${clipLabel(resultMeta.clip)}` : "Use as a clip thumbnail",
                    sendingIndex,
                  }}
                />
                {notice && <p className="text-[12px] text-fg-subtle">{notice}</p>}
              </>
            ) : (
              <PromptGallery onPick={applyTemplate} />
            )}
          </div>
        }
        below={
          <HistoryStrip
            items={history}
            onOpen={(item) => setLightbox({ images: item.images, index: 0, prompt: historyLabel(item.settings) })}
            onRemix={(item) => void remix(item)}
            onMore={historyCursor ? () => { setLoadingMore(true); void loadHistory(historyCursor).finally(() => setLoadingMore(false)); } : undefined}
            loadingMore={loadingMore}
          />
        }
      />
    </>
  );
}
