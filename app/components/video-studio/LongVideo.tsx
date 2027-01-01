"use client";
import { useId, useState } from "react";
import { AssetPicker } from "@/app/components/assets/AssetPicker";
import { ListboxSelect } from "@/app/components/image-studio/ListboxSelect";
import { OptionCards, Segmented, StageEmpty, ToolField, ToolWorkspace } from "@/app/components/tools/ToolWorkspace";
import { Button } from "@/app/components/ui/Button";
import { Checkbox } from "@/app/components/ui/Checkbox";
import { ConfirmDialog } from "@/app/components/ui/ConfirmDialog";
import { PLAN_NAME, tierAtLeast, type TierId } from "@/lib/plans/tiers";
import { getVideoModel, type VideoAspect } from "@/lib/models/videoModels";
import { canUseQuality, type Prices } from "@/lib/video-studio/form";
import { priceFinish } from "@/lib/video-studio/pricing";
import { LONG_MODELS, LONG_SECONDS, MAX_IDEA, WAY_TIER, continuousModels, priceScene, totalSeconds, type LongSettings, type LongWay, type Scene } from "@/lib/video-studio/project";
import { cardButton } from "./ClipCard";
import { SceneCard } from "./SceneCard";
import { FinishedVideo, Note, ProjectList } from "./ProjectParts";
import type { StudioApi } from "./useLongVideo";
import { useProjectActions } from "./useProjectActions";

// 30 and 45-second videos, one step at a time: write the idea, check the
// scenes, make them, then join them into the finished video.

type Form = LongSettings & { targetSeconds: 30 | 45 };
const START: Form = { idea: "", way: "joined", modelId: LONG_MODELS.joined[0], quality: getVideoModel(LONG_MODELS.joined[0])!.defaultQuality, aspect: "9:16", sound: true, chain: true, targetSeconds: 30 };

/** What the whole video costs at the usual scene length, before a list exists. */
function estimate(f: Form, prices: Prices): number {
  const scenes: Scene[] = f.way === "continuous" ? [{ id: "a", seconds: f.targetSeconds, prompt: "", assetId: null }] : Array.from({ length: f.targetSeconds / 15 }, (_, i) => ({ id: String(i), seconds: 15, prompt: "", assetId: null }));
  return scenes.reduce((n, _, i) => n + priceScene(f, scenes, i, prices[f.modelId]).credits, 0);
}

export function LongVideo({ api, tier, prices, unavailable, paused, modeSwitch, onSignIn }: {
  api: StudioApi;
  tier: TierId;
  prices: Prices;
  unavailable: readonly string[];
  paused: boolean;
  modeSwitch: React.ReactNode;
  onSignIn: () => void;
}) {
  const ids = useId();
  const [form, setForm] = useState<Form>(START);
  const [picking, setPicking] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: "remake"; sceneId: string } | { kind: "finish" }>(null);
  const studio = useProjectActions({ api, type: "long", param: "video" });
  const { project, scenes, edit, user, balance, openPlans, busy, working, error, setError, announce } = studio;

  const settings: LongSettings = project?.settings ?? form;
  const model = getVideoModel(settings.modelId)!;
  const allowed = tierAtLeast(tier, WAY_TIER[settings.way]);
  const modelOff = unavailable.includes(model.id);

  function change(patch: Partial<Form>) {
    setError(null);
    setForm((f) => {
      const next = { ...f, ...patch };
      const models = next.way === "continuous" ? continuousModels(next.targetSeconds) : LONG_MODELS.joined;
      if (!models.includes(next.modelId)) next.modelId = models[0];
      const m = getVideoModel(next.modelId)!;
      if (!m.qualities.some((q) => q.id === next.quality && canUseQuality(q, tier))) next.quality = m.defaultQuality;
      if (!m.aspects.includes(next.aspect)) next.aspect = m.aspects[0];
      return next;
    });
  }

  function write() {
    if (!form.idea.trim()) { setError("Describe your video first."); document.getElementById(`${ids}-idea`)?.focus(); return; }
    if (!user) { onSignIn(); return; }
    if (!allowed) { openPlans(); return; }
    void studio.write(form, "Your scene list is ready. Check it before you make the scenes.");
  }

  const sceneCredits = scenes.map((_, i) => priceScene(settings, scenes, i, prices[settings.modelId]).credits);
  const made = (s: Scene) => { const v = project?.scenes.find((x) => x.id === s.id); return !!s.assetId || (!!v?.clip && v.clip.seconds >= s.seconds); };
  const missing = scenes.map((s, i) => ({ s, i })).filter(({ s }) => !made(s));
  const missingCredits = missing.reduce((n, { i }) => n + sceneCredits[i], 0);
  const total = totalSeconds(scenes);
  const target = project?.targetSeconds ?? form.targetSeconds;
  const empty = scenes.findIndex((s) => !s.assetId && !s.prompt.trim());

  const shot = project?.settings.way === "continuous" ? project.scenes[0]?.clip ?? null : null;
  const finishCredits = shot?.draft ? priceFinish(settings.modelId, shot.seconds, prices[settings.modelId])?.credits ?? null : null;
  const patchScene = (id: string, patch: Partial<Scene>) => { setError(null); edit((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s))); };
  const move = (i: number, by: -1 | 1) => edit((l) => { const n = [...l]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });

  const problem = error && <p role="alert" className="text-[13px] text-error">{error}</p>;
  const planNote = user && !allowed && <Note text={`${settings.way === "joined" ? "Long videos need" : "One continuous shot needs"} the ${PLAN_NAME[WAY_TIER[settings.way]]} plan or higher.`} button="See plans" onClick={openPlans} />;
  const shortNote = (needs: number) => user && allowed && needs > balance && <Note text={`This needs ${needs} credits and you have ${balance}.`} button="Get credits" onClick={openPlans} />;

  // ── Step 1: write ──
  if (!project) {
    const continuous = form.way === "continuous";
    const models = continuous ? continuousModels(form.targetSeconds) : LONG_MODELS.joined;
    const cost = estimate(form, prices);
    const finishCost = continuous ? priceFinish(form.modelId, form.targetSeconds, prices[form.modelId])?.credits : undefined;
    const controls = (
      <>
        {modeSwitch}
        <ToolField label="Length"><Segmented label="Length" value={String(form.targetSeconds)} options={LONG_SECONDS.map((s) => [String(s), `${s} seconds`] as const)} onChange={(v) => change({ targetSeconds: Number(v) as 30 | 45 })} /></ToolField>
        <ToolField label="How it's made">
          <OptionCards<LongWay> name={`${ids}-way`} value={form.way} onChange={(way) => change({ way })} options={[["joined", "Joined scenes", "Short scenes you can edit one by one"], ["continuous", "One continuous shot", `No cuts · ${PLAN_NAME[WAY_TIER.continuous]} plan`]]} />
        </ToolField>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor={`${ids}-idea`} className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{continuous ? "Describe the shot" : "Your idea"}</label>
            <span className="text-[11.5px] tabular-nums text-fg-subtle">{form.idea.length}/{MAX_IDEA}</span>
          </div>
          <textarea id={`${ids}-idea`} value={form.idea} maxLength={MAX_IDEA} rows={6} onChange={(e) => change({ idea: e.target.value })}
                    placeholder={continuous ? "A drone follows a red train through green hills at sunrise" : "A day at a small bakery: dough at dawn, bread in the oven, the first customer"}
                    className="w-full resize-y rounded-xl border border-line bg-surface-1 px-3.5 py-3 text-[14px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle focus:border-primary/60" />
        </div>
        <ToolField label="Model">
          <OptionCards name={`${ids}-model`} columns={1} value={form.modelId} onChange={(modelId) => change({ modelId })}
                       options={models.map((id) => [id, getVideoModel(id)!.displayName, unavailable.includes(id) ? "Temporarily unavailable" : `${estimate({ ...form, modelId: id, quality: getVideoModel(id)!.defaultQuality }, prices)} credits for ${form.targetSeconds} seconds at ${getVideoModel(id)!.qualities.find((q) => q.id === getVideoModel(id)!.defaultQuality)!.label}`] as const)} />
        </ToolField>
        <div className="flex flex-col gap-2">
          <p id={`${ids}-shape`} className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Shape</p>
          <ListboxSelect<VideoAspect> labelId={`${ids}-shape`} value={form.aspect} onChange={(aspect) => change({ aspect })} options={model.aspects.map((a) => ({ value: a, label: a }))} />
        </div>
        {model.qualities.length > 1 && (
          <ToolField label="Quality">
            <div role="group" aria-label="Quality" className="flex flex-wrap gap-1.5">
              {model.qualities.map((q) => {
                const lockedQ = !canUseQuality(q, tier);
                return <button key={q.id} type="button" aria-pressed={form.quality === q.id} onClick={() => (lockedQ ? openPlans() : change({ quality: q.id }))} className={`rounded-lg border px-3 py-2 text-[12.5px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${form.quality === q.id ? "border-primary/60 bg-primary/10 text-fg" : "border-line bg-surface-1 text-fg-muted hover:text-fg"}`}>{q.label}{lockedQ && <span className="ml-1.5 text-[11px] text-warning">{PLAN_NAME[q.minTier!]} plan</span>}</button>;
              })}
            </div>
          </ToolField>
        )}
        {model.audioKey && <ToolField label="Sound"><Segmented label="Sound" value={form.sound ? "on" : "off"} options={[["on", "On"], ["off", "Off"]]} onChange={(v) => change({ sound: v === "on" })} /></ToolField>}
        {!continuous && <Checkbox checked={form.chain} onChange={(chain) => change({ chain })} showLabel label="Match scenes: start each one from the last picture of the one before" />}
      </>
    );
    const footer = (
      <>
        {problem}
        {paused && <p role="status" className="text-[13px] text-warning">Video Studio is temporarily unavailable. Please try again later.</p>}
        {planNote}
        {shortNote(cost)}
        <Button className="w-full" onClick={write} loading={working === "write"} disabled={!!working || modelOff || paused}>{continuous ? "Continue" : "Write the scenes"}</Button>
        <p className="text-center text-[11.5px] text-fg-subtle">Free. The video itself is {continuous ? "" : "about "}{cost} credits{finishCost ? `, and finishing it in 1080p later is ${finishCost} more` : ""}.</p>
      </>
    );
    const stage = (
      <ProjectList list={studio.list} failed={studio.listFailed} label="Your long videos" failedTitle="Your long videos didn't load" disabled={!!working} onOpen={(id) => void studio.openById(id)} onRemove={studio.remove} onRetry={() => void studio.loadList()}
                   empty={<StageEmpty icon="editor" title="Make a 30 or 45-second video">Write the idea and we&apos;ll split it into scenes. You check every scene and its price before anything is made.</StageEmpty>} />
    );
    return (
      <>
        <ToolWorkspace title="Video Studio" icon="editor" description="Make a 30 or 45-second video from one idea." controls={controls} footer={footer} stickyFooter stageTitle="Your long videos" stage={stage} />
        <p aria-live="polite" className="sr-only">{announce}</p>
      </>
    );
  }

  // ── Step 2: scenes, then the finished video ──
  const single = settings.way === "continuous";
  const finished = project.result && !project.outdated && project.stage === "done" ? project.result : null;
  const wrongLength = total !== target;
  const canJoin = !single && !missing.length && !wrongLength && !finished;
  const controls = (
    <>
      <button type="button" onClick={studio.close} disabled={!!working} className={`${cardButton} self-start`}>Back to your long videos</button>
      <div>
        <p className="line-clamp-3 text-[14px] font-semibold text-fg">{project.title}</p>
        <p className="mt-1 text-[12.5px] text-fg-muted">{target} seconds · {model.displayName} · {settings.aspect} · {settings.quality}{model.audioKey ? ` · sound ${settings.sound ? "on" : "off"}` : ""}</p>
      </div>
      {!single && (
        <>
          <div>
            <div className="mb-1.5 flex justify-between text-[12.5px]"><span className="text-fg-muted">Scenes add up to</span><span className={`font-semibold tabular-nums ${wrongLength ? "text-warning" : "text-fg"}`}>{total} of {target} s</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden="true"><div className={`h-full ${wrongLength ? "bg-warning" : "bg-primary"}`} style={{ width: `${Math.min(100, (total / target) * 100)}%` }} /></div>
            {wrongLength && <p className="mt-1.5 text-[12px] text-warning">{total < target ? `Add ${target - total} seconds: lengthen a scene or add one.` : `Take off ${total - target} seconds.`}</p>}
          </div>
          <button type="button" className={cardButton} disabled={busy || scenes.length >= target / 5} onClick={() => edit((l) => [...l, { id: crypto.randomUUID(), seconds: 5, prompt: "", assetId: null }])}>Add a scene</button>
        </>
      )}
      <p className="text-[12.5px] text-fg-muted">{single ? "If the shot fails we try once more for free, then refund it." : "If a scene fails we try it once more for free, then refund it. Scenes that worked are kept."}</p>
    </>
  );
  const footer = (
    <>
      {problem}
      {project.message && !busy && <p role="alert" className="text-[13px] text-error">{project.message}</p>}
      {busy ? (
        <p role="status" className="text-center text-[13px] text-fg-muted">{project.stage === "joining" ? "Joining your scenes. This takes a minute or two." : `${project.scenes.filter((s) => s.active).length} ${project.scenes.filter((s) => s.active).length === 1 ? "scene" : "scenes"} being made. You can leave this page and come back.`}</p>
      ) : missing.length > 0 ? (
        <>
          {planNote}
          {shortNote(missingCredits)}
          <Button className="w-full" onClick={() => void studio.make(missingCredits)} loading={working === "make"} disabled={!!working || wrongLength || empty >= 0 || modelOff || paused || !allowed}>
            {single ? "Make the video" : missing.length === scenes.length ? `Make ${missing.length} scenes` : `Make ${missing.length} ${missing.length === 1 ? "scene" : "scenes"}`} · {missingCredits} credits
          </Button>
          <p className="text-center text-[11.5px] text-fg-subtle">{empty >= 0 ? `Describe scene ${empty + 1}, or use your own photo or clip.` : `You have ${balance} credits. ${single ? "" : "Joining is free."}`}</p>
        </>
      ) : canJoin ? (
        <>
          <Button className="w-full" onClick={() => void studio.join()} loading={working === "join"} disabled={!!working}>{project.outdated ? "Join again" : "Join the scenes"} · Free</Button>
          {project.outdated && <p className="text-center text-[11.5px] text-fg-subtle">You changed a scene since the last video.</p>}
        </>
      ) : finished ? (
        <p role="status" className="text-center text-[13px] font-semibold text-fg">Your video is ready.</p>
      ) : null}
    </>
  );
  const stage = (
    <div className="flex flex-col gap-4">
      {finished && (
        <FinishedVideo project={project} editorLabel={single ? "Open in editor" : "Open scenes in editor"} working={!!working} onOpenIn={(where) => void studio.openIn(where)}>
          {finishCredits !== null && <button type="button" className={cardButton} disabled={!!working} onClick={() => setConfirm({ kind: "finish" })}>Finish in 1080p · {finishCredits} credits</button>}
          {shot?.draft?.expiresAt && <p className="w-full text-center text-[12px] text-fg-subtle">Draft. Finish it in 1080p before {new Date(shot.draft.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}.</p>}
        </FinishedVideo>
      )}
      <ol className="flex flex-col gap-3" aria-label="Scenes">
        {scenes.map((s, i) => {
          const view = project.scenes.find((v) => v.id === s.id);
          return (
            <SceneCard key={s.id} scene={s} view={view} index={i} count={scenes.length} aspect={settings.aspect} credits={sceneCredits[i]} single={single} maxPrompt={single ? MAX_IDEA : undefined}
                       locked={project.stage === "joining"} working={!!working} onChange={(patch) => patchScene(s.id, patch)} onMove={(by) => move(i, by)} onRemove={() => edit((l) => l.filter((x) => x.id !== s.id))}
                       onPickOwn={() => setPicking(s.id)} onRemake={() => setConfirm({ kind: "remake", sceneId: s.id })} onCancel={() => view?.active && void studio.cancel(view.active.id)} />
          );
        })}
      </ol>
    </div>
  );
  const remake = confirm?.kind === "remake" ? scenes.findIndex((s) => s.id === confirm.sceneId) : -1;
  return (
    <>
      <ToolWorkspace title="Video Studio" icon="editor" description="Check each scene, then make your video." controls={controls} footer={footer} stickyFooter stageTitle={single ? "Your video" : "Scenes"} stage={stage} />
      <p aria-live="polite" className="sr-only">{announce}</p>
      <AssetPicker open={!!picking} onClose={() => setPicking(null)} accept={["image", "video"]} title="Use your own photo or clip" onSelect={(a) => { patchScene(picking!, { assetId: a.id }); setPicking(null); }} />
      <ConfirmDialog open={remake >= 0} title={single ? "Make this shot again?" : `Make scene ${remake + 1} again?`} message={remake >= 0 ? `A new take costs ${sceneCredits[remake]} credits. The one you have stays in your Assets.` : ""} confirmLabel={remake >= 0 ? `Make · ${sceneCredits[remake]} credits` : "Make"}
                     onConfirm={async () => { const { id } = scenes[remake], credits = sceneCredits[remake]; setConfirm(null); await studio.make(credits, id); }} onClose={() => setConfirm(null)} />
      <ConfirmDialog open={confirm?.kind === "finish"} title="Finish this draft in 1080p?" message={`This costs ${finishCredits} credits and makes a new 1080p video from the same draft.`} confirmLabel={`Finish · ${finishCredits} credits`} onConfirm={async () => { setConfirm(null); await studio.finish(shot!.id, finishCredits!); }} onClose={() => setConfirm(null)} />
    </>
  );
}
