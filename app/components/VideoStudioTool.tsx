"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useAuth } from "./AuthContext";
import { useModKey } from "./useModKey";
import { useOpenPlans } from "./billing/BillingOverlayContext";
import { Button } from "@/app/components/ui/Button";
import { ConfirmDialog } from "@/app/components/ui/ConfirmDialog";
import { Modal } from "@/app/components/ui/Modal";
import { ToolWorkspace, ToolField, Segmented, StageEmpty } from "@/app/components/tools/ToolWorkspace";
import { AssetPicker } from "@/app/components/assets/AssetPicker";
import { ImageSlot } from "@/app/components/image-studio/ImageSlot";
import { ListboxSelect } from "@/app/components/image-studio/ListboxSelect";
import { ClipCard, cardButton } from "@/app/components/video-studio/ClipCard";
import { ReportClipDialog } from "@/app/components/video-studio/ReportClipDialog";
import { Checkbox } from "@/app/components/ui/Checkbox";
import { useToast } from "@/app/components/ui/Toast";
import { LongVideo } from "@/app/components/video-studio/LongVideo";
import { NewsVideo } from "@/app/components/video-studio/NewsVideo";
import { trackFunnel } from "@/app/components/billing/trackFunnel";
import { blockedDetail, type VideoStudioEventMeta } from "@/lib/video-studio/events";
import { ModelPicker } from "@/app/components/video-studio/ModelPicker";
import { isActive, useVideoClips } from "@/app/components/video-studio/useVideoClips";
import { downloadFile } from "@/lib/download-file";
import { PLAN_NAME, type TierId } from "@/lib/plans/tiers";
import { getVideoModel, type VideoAspect } from "@/lib/models/videoModels";
import { MAX_PROMPT_CHARS, maxSecondsFor } from "@/lib/video-studio/settings";
import { MAX_CLIPS_PER_REQUEST, priceFinish } from "@/lib/video-studio/pricing";
import { CLIP_LENGTHS, DEFAULT_FORM, canUseQuality, changesText, cheaperOption, fitForm, formPrice, type Prices, type StudioForm } from "@/lib/video-studio/form";
import { CAMERA_MOVES, VIDEO_IDEAS, toggleMove, type VideoIdea } from "@/lib/video-studio/prompts";
import type { ClipView } from "@/lib/video-studio/view";

// Video Studio: settings on the left, clips on the right. The price on the
// button comes from the same calculation the server charges with, and the
// server refuses if the two ever differ.

interface StudioInfo { tier: TierId; runningLimit: number; unavailable: string[]; headlineCredits: Prices; paused?: boolean }

/** Settings survive signing in, which can reload the page. */
const DRAFT_KEY = "video-studio:form";
const IMPROVE_MAX = 1000;

const newKey = () => crypto.randomUUID();
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function Chips<T extends string | number>({ label, value, options, onChange, text = String }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; text?: (v: T) => string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}
                className={`min-w-11 rounded-lg border px-3 py-2 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${value === o ? "border-primary/60 bg-primary/10 text-fg" : "border-line bg-surface-1 text-fg-muted hover:text-fg"}`}>
          {text(o)}
        </button>
      ))}
    </div>
  );
}

function Ideas({ onPick }: { onPick: (i: VideoIdea) => void }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {VIDEO_IDEAS.map((i) => (
        <li key={i.id}>
          <button type="button" onClick={() => onPick(i)}
                  className="flex h-full w-full flex-col gap-1 rounded-xl border border-line bg-panel p-3 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
            <span className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-fg">{i.title}</span>
              <span className="flex-shrink-0 whitespace-nowrap text-[11px] text-fg-subtle">{i.category} · {i.aspect} · {i.seconds} s</span>
            </span>
            <span className="line-clamp-2 text-[12px] text-fg-muted">{i.prompt}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const STEPS = [["Describe it", "Write what happens in the shot, or add a photo to bring to life."], ["Check the price", "The button always shows the credits before you press it."], ["Use it anywhere", "Finished clips are saved to your Assets."]] as const;

export default function VideoStudioTool() {
  const { user, token, isLoading, openAuthModal, refreshUser } = useAuth();
  const openPlans = useOpenPlans();
  const router = useRouter();
  const { showToast } = useToast();
  const modKey = useModKey();
  const ids = useId();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [info, setInfo] = useState<StudioInfo | null>(null);
  const [blocked, setBlocked] = useState<"hidden" | "error" | null>(null);
  const [mode, setMode] = useState<Mode>("clip");
  const [form, setForm] = useState<StudioForm>(DEFAULT_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; short?: boolean } | null>(null);
  const [picker, setPicker] = useState<null | "model" | "start" | "end" | "ideas">(null);
  const [improving, setImproving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyClip, setBusyClip] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ClipView | null>(null);
  const [finishing, setFinishing] = useState<ClipView | null>(null);
  const [reporting, setReporting] = useState<ClipView | null>(null);
  // Asked again for every new picture, and never remembered.
  const [consent, setConsent] = useState(false);
  const consentRef = useRef<HTMLDivElement>(null);
  const [announce, setAnnounce] = useState("");
  // One key per attempt: kept after a dropped connection so pressing again
  // can't charge twice, replaced once the server has answered.
  const attempt = useRef<{ key: string; body: string } | null>(null);

  const onSettled = useCallback((settled: ClipView[]) => {
    const done = settled.filter((c) => c.stage === "done").length;
    const failed = settled.length - done;
    setAnnounce([done ? `${plural(done, "clip")} ready.` : "", failed ? `${plural(failed, "clip")} didn't work; the credits are back.` : ""].filter(Boolean).join(" "));
    void refreshUser();
  }, [refreshUser]);
  const studio = useVideoClips({ token, signedIn: !!user, onSettled });
  const { api } = studio;

  const track = useCallback((action: VideoStudioEventMeta["action"], detail?: VideoStudioEventMeta["detail"]) => trackFunnel({ type: "video_studio", action, mode: "clip", detail }), []);
  const loadInfo = useCallback(async () => {
    setBlocked(null);
    try {
      const r = await api("");
      if (r.status === 404) { setBlocked("hidden"); return; }
      if (!r.ok) throw new Error();
      setInfo(r.data as unknown as StudioInfo);
      if (user) track("opened");
    } catch { setBlocked("error"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only whether someone is signed in matters, and that reruns it below
  }, [api]);
  useEffect(() => { if (!isLoading) void loadInfo(); }, [isLoading, user?.id, loadInfo]);

  // A notification about a long or news video links to it (?video=… or ?news=…), which its page opens.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address isn't readable during render on the server
    if (params.has("video") || params.has("news")) setMode(params.has("news") ? "news" : "long");
  }, []);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (!saved) return;
      sessionStorage.removeItem(DRAFT_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring what was typed before signing in; storage isn't readable during render
      setForm(fitForm({ ...DEFAULT_FORM, ...(JSON.parse(saved) as Partial<StudioForm>) }, "free").form);
    } catch { /* nothing usable saved */ }
  }, []);

  const tier: TierId = info?.tier ?? "free";
  const prices = useMemo(() => info?.headlineCredits ?? {}, [info]);
  const unavailable = info?.unavailable ?? [];
  const model = getVideoModel(form.modelId)!;
  const price = formPrice(form, prices).credits;
  const total = price * form.count;
  const balance = user?.credits ?? 0;
  const modelOff = unavailable.includes(model.id);
  const shapeFromImage = !!form.start && model.imageSetsShape;
  const short = !!user && balance < total;
  const cheaper = short ? cheaperOption(form, tier, balance, prices, unavailable) : null;
  const running = studio.clips.filter(isActive);

  function change(patch: Partial<StudioForm>) {
    if (patch.start || patch.end) setConsent(false);
    const r = fitForm({ ...form, ...patch }, tier);
    setForm(r.form);
    setNotice(changesText(r.changes));
    setError(null);
  }

  async function improve() {
    if (!user) { signIn(); return; }
    setImproving(true);
    setError(null);
    try {
      const res = await fetch("/api/tools/enhance-prompt", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ prompt: form.prompt.trim(), kind: "video" }) });
      const data = await res.json().catch(() => ({})) as { prompt?: string; error?: string };
      if (!res.ok || !data.prompt) throw new Error(data.error || "The prompt wasn't improved. Try again.");
      change({ prompt: data.prompt.slice(0, MAX_PROMPT_CHARS) });
    } catch (e) {
      setError({ text: e instanceof Error ? e.message : "The prompt wasn't improved. Try again." });
    } finally { setImproving(false); }
  }

  function signIn() {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...form, start: null, end: null })); } catch { /* private mode */ }
    openAuthModal("register", "Video Studio");
  }

  async function generate() {
    if (submitting || modelOff || info?.paused) return;
    if (!form.prompt.trim()) { setError({ text: "Describe your video first." }); promptRef.current?.focus(); return; }
    if (!user) { signIn(); return; }
    if (form.start && !consent) { setError({ text: "Tick the box under your picture first." }); consentRef.current?.scrollIntoView({ block: "center" }); return; }
    if (short) { track("blocked", "credits"); setError({ text: `You need ${total} credits and have ${balance}.`, short: true }); return; }
    const settings = JSON.stringify({ modelId: form.modelId, prompt: form.prompt.trim(), seconds: form.seconds, quality: form.quality, aspect: shapeFromImage ? undefined : form.aspect, sound: form.sound, count: form.count, startAssetId: form.start?.id, endAssetId: form.end?.id, imageConsent: form.start ? true : undefined, expectedCredits: total });
    if (attempt.current?.body !== settings) attempt.current = { key: newKey(), body: settings };
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api("", { method: "POST", body: JSON.stringify({ ...JSON.parse(settings), idempotencyKey: attempt.current.key }) });
      // Kept on a server fault: the clips may exist, and the same key returns them.
      if (r.status < 500) attempt.current = null;
      if (r.ok) {
        const made = r.data.clips as ClipView[];
        studio.add(made);
        setAnnounce(`${plural(made.length, "clip")} started.`);
        // On a phone the clips sit under a long panel: take the user to them.
        if (window.matchMedia("(max-width: 860px)").matches) requestAnimationFrame(() => stageRef.current?.scrollIntoView({ block: "start" }));
        void refreshUser();
        return;
      }
      const code = r.data.code;
      if (r.status === 401) { signIn(); return; }
      if (code !== "price_changed") track("blocked", blockedDetail(code));
      if (code === "plan_required") openPlans();
      if (code === "price_changed" || code === "model_off") void loadInfo();
      if (code === "insufficient_credits") void refreshUser();
      setError({ text: (r.data.error as string) || "Your clip wasn't started. Try again.", short: code === "insufficient_credits" });
    } catch {
      setError({ text: "The connection dropped. Press Generate again; you won't be charged twice." });
    } finally { setSubmitting(false); }
  }

  async function cancel(clip: ClipView) {
    setBusyClip(clip.id);
    try {
      const r = await api(`/jobs/${clip.id}`, { method: "DELETE" });
      if (!r.ok) setError({ text: (r.data.error as string) || "The clip wasn't cancelled." });
      const fresh = await api(`/jobs?ids=${clip.id}`);
      if (fresh.ok) studio.add(fresh.data.clips as ClipView[]);
      void refreshUser();
    } catch { setError({ text: "The clip wasn't cancelled. Check your connection." }); } finally { setBusyClip(null); }
  }

  /** An ended clip's POST action: one at a time, with the server's words if it fails. */
  async function act(clip: ClipView, path: string, failed: string, body?: object): Promise<Record<string, unknown> | null> {
    setBusyClip(clip.id);
    setError(null);
    try {
      const r = await api(`/jobs/${clip.id}/${path}`, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) });
      if (r.ok) return r.data;
      if (r.data.code === "plan_required") openPlans();
      if (r.data.code === "price_changed") void loadInfo();
      setError({ text: (r.data.error as string) || failed, short: r.data.code === "insufficient_credits" });
    } catch { setError({ text: `${failed} Check your connection.` }); } finally { setBusyClip(null); }
    return null;
  }

  async function dismiss(clip: ClipView) {
    if (await act(clip, "hide", "The clip wasn't removed.")) studio.remove(clip.id);
  }

  async function openEditor(clip: ClipView) {
    const r = await act(clip, "to-editor", "The editor didn't open.");
    if (!r) return;
    track("used", "editor");
    router.push(`/dashboard/editor?projectId=${r.editorProjectId as string}`);
  }

  async function addCaptions(clip: ClipView) {
    setBusyClip(clip.id);
    setError(null);
    try {
      const create = (aspect: string) => fetch("/api/captions/projects", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ assetId: clip.assetId, aspect, durationSec: clip.seconds }) });
      const res = await create("original");
      const data = await res.json().catch(() => ({})) as { projectId?: string; error?: string };
      if (!res.ok || !data.projectId) throw new Error(data.error);
      track("used", "captions");
      router.push(`/dashboard/captions/${data.projectId}?step=edit`);
    } catch (e) { setError({ text: (e instanceof Error && e.message) || "Captions didn't open. Try again." }); } finally { setBusyClip(null); }
  }

  async function startFromLastFrame(clip: ClipView) {
    const r = await act(clip, "last-frame", "The last frame wasn't added.");
    if (!r) return;
    change({ start: r.image as StudioForm["start"], end: null });
    setNotice("The clip's last frame is now your start image.");
    promptRef.current?.focus();
  }

  const finishPrice = (clip: ClipView) => (clip.draft ? priceFinish(clip.settings.modelId, clip.seconds, prices[clip.settings.modelId])?.credits ?? null : null);

  async function finish(clip: ClipView) {
    const r = await act(clip, "finish", "The 1080p version wasn't started.", { expectedCredits: finishPrice(clip) });
    setFinishing(null);
    if (!r) return;
    studio.add(r.clips as ClipView[]);
    setAnnounce("1080p version started.");
    void refreshUser();
  }

  async function report(body: object): Promise<boolean> {
    const r = await api(`/jobs/${reporting!.id}/report`, { method: "POST", body: JSON.stringify(body) }).catch(() => null);
    if (r?.ok) showToast("Thanks. Our team will look at it.", "success");
    return !!r?.ok;
  }

  async function remove(clip: ClipView) {
    setBusyClip(clip.id);
    try {
      const res = await fetch(`/api/assets/${clip.assetId}`, { method: "DELETE", credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok && res.status !== 404) throw new Error();
      studio.remove(clip.id);
    } catch { setError({ text: "The clip wasn't deleted. Try again." }); } finally { setBusyClip(null); setDeleting(null); }
  }

  async function runAgain(clip: ClipView) {
    track("used", "again");
    const s = clip.settings;
    const image = async (id: string | null) => {
      if (!id) return null;
      const res = await fetch(`/api/assets/${id}`, { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {} }).catch(() => null);
      const a = res?.ok ? ((await res.json()) as { asset?: { id: string; url: string; name: string } }).asset : null;
      return a ? { id: a.id, url: a.url, name: a.name } : null;
    };
    const [start, end] = await Promise.all([image(s.startAssetId), image(s.endAssetId)]);
    const r = fitForm({ modelId: s.modelId, prompt: s.prompt, seconds: s.seconds, aspect: s.aspect ?? form.aspect, quality: s.quality, sound: s.sound, count: 1, start, end }, tier);
    const lost = (s.startAssetId && !start) || (s.endAssetId && !end);
    setForm(r.form);
    setError(null);
    setNotice([lost ? "An image from that clip is no longer in your Assets." : "Settings loaded. Press Generate for a new take.", changesText(r.changes)].filter(Boolean).join(" "));
    promptRef.current?.focus();
  }

  function pickIdea(i: VideoIdea) {
    change({ prompt: i.prompt, aspect: i.aspect, seconds: i.seconds });
    setPicker(null);
    promptRef.current?.focus();
  }

  if (blocked) {
    return (
      <div className="w-full px-(--page-gutter) pb-10">
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-panel p-8 text-center">
          <h1 className="text-[19px] font-bold text-fg">{blocked === "hidden" ? "Video Studio isn't available yet" : "Video Studio didn't load"}</h1>
          <p className="max-w-sm text-[13.5px] text-fg-muted">{blocked === "hidden" ? "We're still testing it. Your other AI tools are ready to use." : "Check your connection and try again."}</p>
          {blocked === "hidden" ? <Button href="/dashboard/tools" variant="secondary">See AI tools</Button> : <Button onClick={() => void loadInfo()} variant="secondary">Try again</Button>}
        </div>
      </div>
    );
  }

  const modeSwitch = <Segmented<Mode> label="What to make" value={mode} options={MODES} onChange={setMode} />;
  if (mode !== "clip") {
    const Page = mode === "long" ? LongVideo : NewsVideo;
    return <Page api={api} tier={tier} prices={prices} unavailable={unavailable} paused={!!info?.paused} modeSwitch={modeSwitch} onSignIn={signIn} />;
  }

  const controls = (
    <>
      {modeSwitch}
      <div className="flex flex-col gap-2">
        <p id={`${ids}-model`} className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Model</p>
        <button type="button" aria-haspopup="dialog" aria-labelledby={`${ids}-model ${ids}-model-value`} onClick={() => setPicker("model")}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface-1 px-3.5 py-3 text-left transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
          <span id={`${ids}-model-value`} className="min-w-0">
            <span className="block truncate text-[14px] font-semibold text-fg">{model.displayName}</span>
            <span className="block truncate text-[12px] text-fg-subtle">{modelOff ? "Temporarily unavailable. Try another model." : model.bestFor}</span>
          </span>
          <span aria-hidden="true" className="flex-shrink-0 text-[12px] font-semibold text-fg-muted">Change</span>
        </button>
      </div>

      <ToolField label="Images" hint="Optional">
        <div className="flex gap-4">
          {(["start", "end"] as const).filter((k) => k === "start" || (model.endImage && form.start)).map((k) => (
            <div key={k} className="flex flex-col items-center gap-1">
              <ImageSlot image={form[k]} onAdd={() => (user ? setPicker(k) : signIn())} onRemove={() => change(k === "start" ? { start: null, end: null } : { end: null })}
                         addLabel={k === "start" ? "Add a start image" : "Add an end image"} removeLabel={k === "start" ? "Remove the start image" : "Remove the end image"} />
              <span className="text-[11.5px] text-fg-subtle">{k === "start" ? "Start" : "End"}</span>
            </div>
          ))}
          {!form.start && <p className="self-center text-[12.5px] text-fg-muted">Your video begins from this picture.</p>}
        </div>
        {form.start && (
          <div ref={consentRef}>
            <Checkbox checked={consent} onChange={(v) => { setConsent(v); setError(null); }} showLabel label="I may use this picture, and anyone in it has agreed to be in an AI video" />
          </div>
        )}
      </ToolField>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={`${ids}-prompt`} className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Describe your video</label>
          <span className="text-[11.5px] tabular-nums text-fg-subtle">{form.prompt.length}/{MAX_PROMPT_CHARS}</span>
        </div>
        <textarea ref={promptRef} id={`${ids}-prompt`} value={form.prompt} maxLength={MAX_PROMPT_CHARS} rows={5}
                  onChange={(e) => { setForm((f) => ({ ...f, prompt: e.target.value })); setError(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void generate(); } }}
                  placeholder="A cup of chai being poured at a street stall, morning light, steam rising"
                  className="w-full resize-y rounded-xl border border-line bg-surface-1 px-3.5 py-3 text-[14px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle focus:border-primary/60" />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={cardButton} onClick={() => void improve()} disabled={improving || !form.prompt.trim() || form.prompt.length > IMPROVE_MAX}>{improving ? "Improving…" : "Improve prompt"}</button>
          <button type="button" className={cardButton} onClick={() => setPicker("ideas")} aria-haspopup="dialog">Ideas</button>
        </div>
      </div>

      <ToolField label="Camera move" hint="Optional">
        <div className="flex flex-wrap gap-1.5">
          {CAMERA_MOVES.map((m) => {
            const on = form.prompt.includes(m.text);
            return (
              <button key={m.id} type="button" aria-pressed={on} disabled={!on && form.prompt.length + m.text.length + 1 > MAX_PROMPT_CHARS}
                      onClick={() => change({ prompt: toggleMove(form.prompt, m.text) })}
                      className={`rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50 ${on ? "border-primary/60 bg-primary/10 text-fg" : "border-line text-fg-muted hover:text-fg"}`}>
                {m.label}
              </button>
            );
          })}
        </div>
      </ToolField>

      <ToolField label="Length">
        <Chips label="Length" value={form.seconds} options={CLIP_LENGTHS.filter((s) => s <= maxSecondsFor(model, !!form.end))} onChange={(seconds) => change({ seconds })} text={(s) => `${s} s`} />
      </ToolField>

      {shapeFromImage ? (
        <ToolField label="Shape"><p className="text-[12.5px] text-fg-muted">{model.displayName} follows the shape of your start image.</p></ToolField>
      ) : (
        <div className="flex flex-col gap-2">
          <p id={`${ids}-shape`} className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Shape</p>
          <ListboxSelect<VideoAspect> labelId={`${ids}-shape`} value={form.aspect} onChange={(aspect) => change({ aspect })}
                         options={model.aspects.map((a) => ({ value: a, label: a, description: SHAPE_USE[a], meta: SHAPE_USE[a] ? <span aria-hidden="true" className="text-[12px] text-fg-subtle">{SHAPE_USE[a]}</span> : undefined }))} />
        </div>
      )}

      <ToolField label="Quality">
        <div role="group" aria-label="Quality" className="flex flex-wrap gap-1.5">
          {model.qualities.map((q) => {
            const locked = !canUseQuality(q, tier);
            return (
              <button key={q.id} type="button" aria-pressed={form.quality === q.id} onClick={() => (locked ? openPlans() : change({ quality: q.id }))}
                      className={`rounded-lg border px-3 py-2 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${form.quality === q.id ? "border-primary/60 bg-primary/10 text-fg" : "border-line bg-surface-1 text-fg-muted hover:text-fg"}`}>
                {q.label}{locked && <span className="ml-1.5 text-[11px] text-warning">{PLAN_NAME[q.minTier!]} plan</span>}
              </button>
            );
          })}
        </div>
      </ToolField>

      <div className="flex flex-wrap gap-x-8 gap-y-5">
        <ToolField label="Sound">
          {model.audioKey
            ? <Segmented label="Sound" value={form.sound ? "on" : "off"} options={[["on", "On"], ["off", "Off"]]} onChange={(v) => change({ sound: v === "on" })} />
            : <p className="py-1.5 text-[12.5px] text-fg-muted">{model.soundNote ?? "This model has no sound setting"}</p>}
        </ToolField>
        <ToolField label="Number of clips">
          <Chips label="Number of clips" value={form.count} options={Array.from({ length: MAX_CLIPS_PER_REQUEST }, (_, i) => i + 1)} onChange={(count) => change({ count })} />
        </ToolField>
      </div>
    </>
  );

  const footer = (
    <>
      {info?.paused && <p role="status" className="text-[13px] text-warning">Video Studio is temporarily unavailable. Please try again later.</p>}
      {notice && <p role="status" className="text-[12.5px] text-fg-muted">{notice}</p>}
      {error && <p role="alert" className="text-[13px] text-error">{error.text}</p>}
      {(error?.short || short) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-[12.5px] text-fg">
          {!error?.short && <p className="w-full">This needs {total} credits and you have {balance}.</p>}
          <button type="button" className={cardButton} onClick={openPlans}>Get credits</button>
          {cheaper && <button type="button" className={cardButton} onClick={() => change({ modelId: cheaper.modelId, quality: cheaper.quality })}>Use {cheaper.label} · {cheaper.credits}</button>}
        </div>
      )}
      <Button onClick={() => void generate()} loading={submitting} disabled={submitting || modelOff || !info || info.paused} className="w-full">
        Generate · {plural(total, "credit")}
      </Button>
      <p className="text-center text-[11.5px] text-fg-subtle">
        {form.count > 1 ? `${price} credits a clip. ` : ""}{user ? `You have ${plural(balance, "credit")}. ` : ""}Failed clips are refunded.<span className="hidden sm:inline"> {modKey}+Enter</span>
      </p>
    </>
  );

  const stage = studio.clips.length ? (
    <div className="flex flex-col gap-4">
      {running.length > 0 && <p className="text-[12.5px] text-fg-muted">You can leave this page. Clips keep going and are saved to your Assets.</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3" aria-label="Your clips">
        {studio.clips.map((c) => (
          <ClipCard key={c.id} clip={c} busy={busyClip === c.id} onCancel={() => void cancel(c)} onRunAgain={() => void runAgain(c)}
                    onDownload={() => { track("used", "download"); downloadFile(c.url!, `clipiro-${c.id.slice(-6)}.mp4`); }}
                    onDelete={() => (c.stage === "done" ? setDeleting(c) : void dismiss(c))}
                    onCaptions={() => void addCaptions(c)} onEditor={() => void openEditor(c)} onLastFrame={() => void startFromLastFrame(c)}
                    onFinish={() => setFinishing(c)} onReport={() => setReporting(c)} finishCredits={finishPrice(c)} />
        ))}
      </ul>
      {studio.hasMore && <Button variant="secondary" onClick={studio.loadMore} loading={studio.loading} className="self-center">Show older clips</Button>}
    </div>
  ) : studio.loadError ? (
    <StageEmpty icon="editor" title="Your clips didn't load"><button type="button" className={cardButton} onClick={studio.reload}>Try again</button></StageEmpty>
  ) : user && studio.loading ? (
    <p role="status" className="flex min-h-[320px] flex-1 items-center justify-center text-[13px] text-fg-subtle">Loading your clips…</p>
  ) : (
    <div className="flex flex-col gap-5 rounded-xl border border-dashed border-line-strong bg-surface-1 p-5">
      <ol className="grid gap-4 sm:grid-cols-3">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span aria-hidden="true" className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary/15 text-[12.5px] font-bold text-brand">{i + 1}</span>
            <span><span className="block text-[13.5px] font-semibold text-fg">{t}</span><span className="block text-[12.5px] text-fg-muted">{d}</span></span>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-3">
        <h3 className="text-[14px] font-semibold text-fg">Start from an idea</h3>
        <Ideas onPick={pickIdea} />
      </div>
    </div>
  );

  return (
    <>
      <ToolWorkspace title="Video Studio" icon="editor" description="Make short video clips from words or a photo." controls={controls} footer={footer} stickyFooter stageTitle="Your clips" stage={<div ref={stageRef} className="flex flex-1 scroll-mt-4 flex-col">{stage}</div>} />
      <p aria-live="polite" className="sr-only">{announce}</p>
      <ModelPicker open={picker === "model"} onClose={() => setPicker(null)} value={form.modelId} tier={tier} prices={prices} unavailable={unavailable} onPick={(modelId) => change({ modelId, quality: getVideoModel(modelId)!.qualities.some((q) => q.id === form.quality) ? form.quality : getVideoModel(modelId)!.defaultQuality })} onLocked={() => { setPicker(null); openPlans(); }} />
      <Modal open={picker === "ideas"} onClose={() => setPicker(null)} title="Start from an idea" variant="fullscreen"><div className="mx-auto w-full max-w-4xl px-4 pb-16 pt-8 sm:px-8"><Ideas onPick={pickIdea} /></div></Modal>
      <AssetPicker open={picker === "start" || picker === "end"} onClose={() => setPicker(null)} accept={["image"]} title={picker === "end" ? "Choose an end image" : "Choose a start image"}
                   onSelect={(a) => { const image = { id: a.id, url: a.url, name: a.name }; change(picker === "end" ? { end: image } : { start: image }); setPicker(null); }} />
      <ConfirmDialog open={!!finishing} title="Finish this draft in 1080p?" message={finishing ? `This costs ${finishPrice(finishing)} credits and makes a new 1080p clip from the same draft.` : ""} confirmLabel={finishing ? `Finish · ${finishPrice(finishing)} credits` : "Finish"} onConfirm={() => finish(finishing!)} onClose={() => setFinishing(null)} />
      <ReportClipDialog open={!!reporting} onClose={() => setReporting(null)} onSend={report} />
      <ConfirmDialog open={!!deleting} title="Delete this clip?" message={deleting?.assetId ? "It moves to the archive in your Assets, where you can restore it for a while." : "This clip isn't in your Assets, so it can't be restored. Download it first if you want to keep it."} confirmLabel="Delete" danger onConfirm={() => (deleting!.assetId ? remove(deleting!) : dismiss(deleting!).then(() => setDeleting(null)))} onClose={() => setDeleting(null)} />
    </>
  );
}

type Mode = "clip" | "long" | "news";
const MODES = [["clip", "Clip"], ["long", "Long video"], ["news", "News"]] as const;
const SHAPE_USE: Partial<Record<VideoAspect, string>> = { "9:16": "Reels and Shorts", "16:9": "YouTube", "1:1": "Feed", "4:3": "Classic", "3:4": "Portrait post", "21:9": "Cinematic" };
