"use client";
import { useId, useState } from "react";
import { AssetPicker } from "@/app/components/assets/AssetPicker";
import { ListboxSelect } from "@/app/components/image-studio/ListboxSelect";
import { Segmented, StageEmpty, ToolField, ToolWorkspace } from "@/app/components/tools/ToolWorkspace";
import { Button } from "@/app/components/ui/Button";
import { Checkbox } from "@/app/components/ui/Checkbox";
import { ConfirmDialog } from "@/app/components/ui/ConfirmDialog";
import { useVoiceCatalog, type CatalogVoice } from "@/app/components/voices/useVoiceCatalog";
import { getVideoModel, type VideoAspect } from "@/lib/models/videoModels";
import { PLAN_NAME, tierAtLeast, type TierId } from "@/lib/plans/tiers";
import type { Prices } from "@/lib/video-studio/form";
import { MAX_FACTS, MAX_HEADLINE, MAX_SOURCE, NEWS_LANGUAGES, NEWS_MODEL, NEWS_TIER, NEWS_WORDS, countWords, newsSettings, newsShots, newsVoiceCredits, type NewsLanguage } from "@/lib/video-studio/news";
import { LONG_SECONDS, isAiScene, priceScene, type Scene } from "@/lib/video-studio/project";
import { cardButton } from "./ClipCard";
import { FinishedVideo, Note, ProjectList } from "./ProjectParts";
import { ReportClipDialog } from "./ReportClipDialog";
import { SceneCard } from "./SceneCard";
import type { StudioApi } from "./useLongVideo";
import { useProjectActions } from "./useProjectActions";

// A 30 or 45-second news video: the user's facts in, a script they approve, a
// voice, and one picture for every five seconds.

const label = "text-[11px] font-semibold uppercase tracking-wide text-fg-subtle";
const input = "w-full rounded-xl border border-line bg-surface-1 px-3.5 py-3 text-[14px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle focus:border-primary/60 disabled:opacity-70";

/** Voices for this language: ours that speak it, then the library's. */
const voicesFor = (voices: CatalogVoice[], language: NewsLanguage) => voices.filter((v) => v.category !== "cloned" && (v.category === "starter" || v.languages.includes(language))).sort((a, b) => Number(b.languages.includes(language)) - Number(a.languages.includes(language))).slice(0, 60);

export function NewsVideo({ api, tier, prices, unavailable, paused, modeSwitch, onSignIn }: {
  api: StudioApi;
  tier: TierId;
  prices: Prices;
  unavailable: readonly string[];
  paused: boolean;
  modeSwitch: React.ReactNode;
  onSignIn: () => void;
}) {
  const ids = useId();
  const [form, setForm] = useState<{ language: NewsLanguage; targetSeconds: 30 | 45; aspect: VideoAspect; facts: string; source: string }>({ language: "en", targetSeconds: 30, aspect: "9:16", facts: "", source: "" });
  const [picking, setPicking] = useState<string | null>(null);
  const [remaking, setRemaking] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  /** The exact words the boxes below were ticked for; any edit unticks them. */
  const [approvedFor, setApprovedFor] = useState<string | null>(null);
  const studio = useProjectActions({ api, type: "news", param: "news" });
  const { voices } = useVoiceCatalog();
  const { project, scenes, news, edit, editNews, user, balance, openPlans, busy, working, error, setError, announce } = studio;
  const model = getVideoModel(NEWS_MODEL)!;
  const allowed = tierAtLeast(tier, NEWS_TIER);
  const aiPrice = prices[NEWS_MODEL];
  const modelOff = unavailable.includes(NEWS_MODEL);
  const change = (patch: Partial<typeof form>) => { setError(null); setForm((f) => ({ ...f, ...patch })); };

  const problem = error && <p role="alert" className="text-[13px] text-error">{error}</p>;
  const pausedNote = paused && <p role="status" className="text-[13px] text-warning">Video Studio is temporarily unavailable. Please try again later.</p>;
  const planNote = user && !allowed && <Note text={`News videos need the ${PLAN_NAME[NEWS_TIER]} plan or higher.`} button="See plans" onClick={openPlans} />;

  // ── Step 1: the facts ──
  if (!project || !news) {
    const shot = priceScene(newsSettings("", form.aspect), [{ id: "a", seconds: 5, prompt: "x", assetId: null }], 0, aiPrice).credits;
    const most = shot * newsShots(form.targetSeconds) + newsVoiceCredits("x".repeat(NEWS_WORDS[form.targetSeconds].aim * 6));
    const write = () => {
      if (!form.facts.trim()) { setError("Paste the facts first."); document.getElementById(`${ids}-facts`)?.focus(); return; }
      if (!form.source.trim()) { setError("Name the source. It appears on screen."); document.getElementById(`${ids}-source`)?.focus(); return; }
      if (!user) { onSignIn(); return; }
      if (!allowed) { openPlans(); return; }
      void studio.write({ ...form, type: "news", voice: voicesFor(voices, form.language)[0]?.slug ?? "" }, "Your script is ready. Check it before you make the video.");
    };
    const controls = (
      <>
        {modeSwitch}
        <ToolField label="Length"><Segmented label="Length" value={String(form.targetSeconds)} options={LONG_SECONDS.map((s) => [String(s), `${s} seconds`] as const)} onChange={(v) => change({ targetSeconds: Number(v) as 30 | 45 })} /></ToolField>
        <ToolField label="Language"><Segmented<NewsLanguage> label="Language" value={form.language} options={NEWS_LANGUAGES} onChange={(language) => change({ language })} /></ToolField>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2"><label htmlFor={`${ids}-facts`} className={label}>The facts</label><span className="text-[11.5px] tabular-nums text-fg-subtle">{form.facts.length}/{MAX_FACTS}</span></div>
          <textarea id={`${ids}-facts`} value={form.facts} maxLength={MAX_FACTS} rows={8} onChange={(e) => change({ facts: e.target.value })} aria-describedby={`${ids}-facts-help`} className={`${input} resize-y`}
                    placeholder="What happened, where, when, who said it, and any numbers" />
          <p id={`${ids}-facts-help`} className="text-[12px] text-fg-subtle">The script uses only what you write here. We don&apos;t look anything up.</p>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${ids}-source`} className={label}>Source</label>
          <input id={`${ids}-source`} value={form.source} maxLength={MAX_SOURCE} onChange={(e) => change({ source: e.target.value })} placeholder="City council press note, 3 January" className={input} />
          <p className="text-[12px] text-fg-subtle">Shown on screen for the whole video.</p>
        </div>
        <div className="flex flex-col gap-2">
          <p id={`${ids}-shape`} className={label}>Shape</p>
          <ListboxSelect<VideoAspect> labelId={`${ids}-shape`} value={form.aspect} onChange={(aspect) => change({ aspect })} options={model.aspects.map((a) => ({ value: a, label: a }))} />
        </div>
      </>
    );
    const footer = (
      <>
        {problem}{pausedNote}{planNote}
        <Button className="w-full" onClick={write} loading={working === "write"} disabled={!!working || paused}>Write the script</Button>
        <p className="text-center text-[11.5px] text-fg-subtle">Free. The video is up to about {most} credits, and less when you use your own pictures.</p>
      </>
    );
    const stage = (
      <ProjectList list={studio.list} failed={studio.listFailed} label="Your news videos" failedTitle="Your news videos didn't load" disabled={!!working} onOpen={(id) => void studio.openById(id)} onRemove={studio.remove} onRetry={() => void studio.loadList()}
                   empty={<StageEmpty icon="editor" title="Make a news video from your facts">We write a short script from your facts and nothing else. You approve it before anything is made.</StageEmpty>} />
    );
    return (
      <>
        <ToolWorkspace title="Video Studio" icon="editor" description="Turn your own facts into a 30 or 45-second news video." controls={controls} footer={footer} stickyFooter stageTitle="Your news videos" stage={stage} />
        <p aria-live="polite" className="sr-only">{announce}</p>
      </>
    );
  }

  // ── Step 2: approve, make, and the finished video ──
  const target = project.targetSeconds;
  const view = project.news!;
  const locked = busy || !!working;
  const words = countWords(news.script), limit = NEWS_WORDS[target];
  const choices = voicesFor(voices, view.language);
  const voice = voices.find((v) => v.slug === news.voice);
  const sceneCredits = scenes.map((_, i) => priceScene(project.settings, scenes, i, aiPrice).credits);
  const made = (s: Scene) => !isAiScene(s) || !!project.scenes.find((x) => x.id === s.id)?.clip;
  const missing = scenes.map((s, i) => ({ s, i })).filter(({ s }) => !made(s));
  // The server knows whether the voice still matches what was last saved.
  const voiceReady = view.voiceReady && news.script === view.script && news.voice === view.voice;
  const voiceCredits = voiceReady ? 0 : newsVoiceCredits(news.script, voice?.creditMultiplier ?? 1);
  const credits = missing.reduce((n, { i }) => n + sceneCredits[i], 0) + voiceCredits;
  const text = JSON.stringify([news.headline, news.script, news.source]);
  const unchanged = view.approved && news.headline === view.headline && news.script === view.script && news.source === view.source;
  const approved = unchanged || approvedFor === text;
  const todo = missing.length > 0 || !voiceReady || !unchanged;
  const sensitiveAi = view.sensitive && scenes.some(isAiScene);
  const blank = scenes.findIndex((s) => isAiScene(s) && !s.prompt.trim());
  const stop = !news.headline.trim() ? "Write a headline." : !news.source.trim() ? "Name the source." : !words ? "Write the script." : words > limit.max ? `Cut the script to ${limit.max} words.` : !news.voice ? "Choose a voice." : sensitiveAi ? "Use your own picture or a plain card for every shot." : blank >= 0 ? `Describe shot ${blank + 1}, or use your own picture.` : !approved ? "Tick the box above to approve the script." : null;
  const finished = project.result && !project.outdated && project.stage === "done" && !todo ? project.result : null;
  const patchScene = (id: string, patch: Partial<Scene>) => { setError(null); edit((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s))); };
  const move = (i: number, by: -1 | 1) => edit((l) => { const n = [...l]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });

  const controls = (
    <>
      <button type="button" onClick={studio.close} disabled={!!working} className={`${cardButton} self-start`}>Back to your news videos</button>
      <p className="text-[12.5px] text-fg-muted">{target} seconds · {view.language === "hi" ? "Hindi" : "English"} · {project.settings.aspect}</p>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2"><label htmlFor={`${ids}-headline`} className={label}>Headline</label><span className="text-[11.5px] tabular-nums text-fg-subtle">{news.headline.length}/{MAX_HEADLINE}</span></div>
        <input id={`${ids}-headline`} lang={view.language} value={news.headline} maxLength={MAX_HEADLINE} disabled={locked} onChange={(e) => editNews({ headline: e.target.value })} className={input} />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2"><label htmlFor={`${ids}-script`} className={label}>Script</label><span className={`text-[11.5px] tabular-nums ${words > limit.max ? "text-warning" : "text-fg-subtle"}`}>{words} of {limit.max} words</span></div>
        <textarea id={`${ids}-script`} lang={view.language} value={news.script} rows={9} disabled={locked} onChange={(e) => editNews({ script: e.target.value })} className={`${input} resize-y`} />
        <details className="text-[12.5px] text-fg-muted"><summary className="cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">Your facts</summary><p className="mt-2 whitespace-pre-wrap rounded-lg bg-surface-1 p-3">{view.facts}</p></details>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-source2`} className={label}>Source</label>
        <input id={`${ids}-source2`} value={news.source} maxLength={MAX_SOURCE} disabled={locked} onChange={(e) => editNews({ source: e.target.value })} className={input} />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-voice`} className={label}>Voice</label>
        <select id={`${ids}-voice`} value={news.voice} disabled={locked} onChange={(e) => editNews({ voice: e.target.value })} className={input}>
          {!choices.some((v) => v.slug === news.voice) && <option value={news.voice}>{voice?.label ?? "Choose a voice"}</option>}
          {choices.map((v) => <option key={v.slug} value={v.slug}>{v.label}{v.description ? ` · ${v.description}` : ""}</option>)}
        </select>
        {voice?.previewUrl && <audio key={voice.slug} controls preload="none" src={voice.previewUrl} aria-label={`Sample of ${voice.label}`} className="h-10 w-full" />}
      </div>
      {todo && <Checkbox checked={approved} disabled={locked || unchanged} onChange={(on) => setApprovedFor(on ? text : null)} showLabel label="I checked this script. It is accurate, and I may use the facts and pictures in it." />}
    </>
  );
  const active = project.scenes.filter((s) => s.active).length;
  const footer = (
    <>
      {problem}{pausedNote}
      {project.message && !busy && <p role="alert" className="text-[13px] text-error">{project.message}</p>}
      {busy ? (
        <p role="status" className="text-center text-[13px] text-fg-muted">{project.stage === "joining" ? "Putting your news video together. This takes a minute or two." : `${active} ${active === 1 ? "shot" : "shots"} being made. You can leave this page and come back.`}</p>
      ) : todo ? (
        <>
          {planNote}
          {user && allowed && credits > balance && <Note text={`This needs ${credits} credits and you have ${balance}. Your own pictures and plain cards are free.`} button="Get credits" onClick={openPlans} />}
          <Button className="w-full" onClick={() => void studio.make(credits, undefined, { approved: true })} loading={working === "make"} disabled={!!working || !!stop || paused || !allowed || (modelOff && missing.length > 0)}>{missing.length ? `Make the voice and ${missing.length} ${missing.length === 1 ? "shot" : "shots"}` : voiceReady ? "Approve the changes" : "Make the voice"} · {credits} credits</Button>
          <p className="text-center text-[11.5px] text-fg-subtle">{stop ?? `You have ${balance} credits. Putting the video together is free.`}</p>
        </>
      ) : !finished ? (
        <Button className="w-full" onClick={() => void studio.join()} loading={working === "join"} disabled={!!working}>{project.outdated ? "Build the video again" : "Build the video"} · Free</Button>
      ) : (
        <p role="status" className="text-center text-[13px] font-semibold text-fg">Your news video is ready.</p>
      )}
    </>
  );
  const stage = (
    <div className="flex flex-col gap-4">
      {finished && (
        <FinishedVideo project={project} editorLabel="Open in editor" captions={false} working={!!working} onOpenIn={(where) => void studio.openIn(where)}>
          {finished.assetId && <button type="button" className={cardButton} onClick={() => setReporting(true)}>Report</button>}
        </FinishedVideo>
      )}
      {view.sensitive && <p role="note" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-[13px] text-fg">This topic needs care, so it can&apos;t use AI pictures. Use your own photos or clips, or a plain card, for every shot.</p>}
      <ol className="flex flex-col gap-3" aria-label="Shots">
        {scenes.map((s, i) => {
          const v = project.scenes.find((x) => x.id === s.id);
          return (
            <SceneCard key={s.id} noun="Shot" scene={s} view={v} index={i} count={scenes.length} aspect={project.settings.aspect} credits={sceneCredits[i]} single={false} fixed noAi={view.sensitive}
                       locked={locked} working={!!working} onChange={(patch) => patchScene(s.id, patch)} onMove={(by) => move(i, by)} onRemove={() => {}}
                       onPickOwn={() => setPicking(s.id)} onRemake={() => setRemaking(s.id)} onCancel={() => v?.active && void studio.cancel(v.active.id)} />
          );
        })}
      </ol>
    </div>
  );
  const remake = scenes.findIndex((s) => s.id === remaking);
  return (
    <>
      <ToolWorkspace title="Video Studio" icon="editor" description="Check the script and pictures, then make your news video." controls={controls} footer={footer} stickyFooter stageTitle="Shots" stage={stage} />
      <p aria-live="polite" className="sr-only">{announce}</p>
      <AssetPicker open={!!picking} onClose={() => setPicking(null)} accept={["image", "video"]} title="Use your own photo or clip" onSelect={(a) => { patchScene(picking!, { assetId: a.id, plain: undefined }); setPicking(null); }} />
      <ConfirmDialog open={remake >= 0} title={`Make shot ${remake + 1} again?`} message={remake >= 0 ? `A new take costs ${sceneCredits[remake]} credits. The one you have stays in your Assets.` : ""} confirmLabel={remake >= 0 ? `Make · ${sceneCredits[remake]} credits` : "Make"}
                     onConfirm={async () => { const { id } = scenes[remake], c = sceneCredits[remake]; setRemaking(null); await studio.make(c, id); }} onClose={() => setRemaking(null)} />
      <ReportClipDialog open={reporting} onClose={() => setReporting(false)} onSend={async (body) => (await api(`/projects/${project.id}/report`, { method: "POST", body: JSON.stringify(body) }).catch(() => null))?.ok ?? false} />
    </>
  );
}
