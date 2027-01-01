"use client";
import { useId } from "react";
import { cardButton } from "./ClipCard";
import { MAX_CARD_TEXT, MAX_SCENE_PROMPT, SCENE_SECONDS, isAiScene, type Scene } from "@/lib/video-studio/project";
import type { SceneView } from "@/lib/video-studio/projects";

// One scene of a long video: what it shows, its words, its length, and what
// can be done with it.

const ACTIVE_TEXT = { waiting: "Waiting for its turn", creating: "Creating", saving: "Saving" } as Record<string, string>;
const iconButton = "flex h-9 w-9 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-40";

function Arrow({ up }: { up?: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 ${up ? "" : "rotate-180"}`} aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>;
}

export function SceneCard({ scene, view, index, count, aspect, credits, locked, working, single, noun = "Scene", fixed = false, noAi = false, maxPrompt = MAX_SCENE_PROMPT, onChange, onMove, onRemove, onPickOwn, onRemake, onCancel }: {
  scene: Scene;
  view?: SceneView;
  index: number;
  count: number;
  aspect: string;
  /** What making this scene with AI costs. */
  credits: number;
  /** The list can't change right now. */
  locked: boolean;
  working: boolean;
  /** One continuous shot: no length, order or own media. */
  single: boolean;
  noun?: string;
  /** News shots: always five seconds, can't be removed, and may be a plain card. */
  fixed?: boolean;
  /** This video can't use AI pictures. */
  noAi?: boolean;
  maxPrompt?: number;
  onChange: (patch: Partial<Scene>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onPickOwn: () => void;
  onRemake: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const n = index + 1;
  const name = single ? "Your shot" : `${noun} ${n}`;
  const own = scene.assetId && view?.assetId === scene.assetId ? view.asset : null;
  const active = view?.active ?? null;
  // A clip made for a shorter scene no longer fills this one.
  const thing = noun.toLowerCase();
  const clip = isAiScene(scene) && view?.clip && view.clip.seconds >= scene.seconds ? view.clip : null;
  const [w, h] = aspect.split(":").map(Number);
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface-1 p-3 sm:flex-row" aria-label={name}>
      <div className="relative mx-auto flex w-full max-w-[150px] flex-shrink-0 items-center justify-center self-start overflow-hidden rounded-lg bg-black/40 text-center sm:mx-0" style={{ aspectRatio: `${w} / ${h}` }}>
        {own?.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link to the user's own file
          <img src={own.url} alt={own.name} className="h-full w-full object-cover" />
        ) : own || clip ? (
          <video key={own?.id ?? clip!.id} src={own?.url ?? clip!.url!} poster={clip?.thumbnailUrl ?? undefined} controls playsInline preload="metadata" aria-label={`${name}: ${own?.name ?? "AI clip"}`} className="h-full w-full object-cover" />
        ) : scene.plain ? (
          <p className="flex h-full w-full items-center justify-center overflow-hidden bg-[#0f172a] p-2 text-[12px] font-bold text-white">{scene.prompt || "Plain card"}</p>
        ) : (
          <p className="p-2 text-[12px] text-fg-subtle">{active ? "" : "Not made yet"}</p>
        )}
        {active && (
          <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 p-2">
            <span aria-hidden="true" className={`h-6 w-6 rounded-full border-2 border-line-strong ${active.stage === "waiting" ? "" : "border-t-primary motion-safe:animate-spin"}`} />
            <span className="text-[12px] font-semibold text-white">{ACTIVE_TEXT[active.stage]}</span>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-fg">{name}</h3>
          {!single && (
            <div className="flex gap-1.5">
              <button type="button" className={iconButton} aria-label={`Move ${thing} ${n} up`} disabled={locked || index === 0} onClick={() => onMove(-1)}><Arrow up /></button>
              <button type="button" className={iconButton} aria-label={`Move ${thing} ${n} down`} disabled={locked || index === count - 1} onClick={() => onMove(1)}><Arrow /></button>
              {!fixed && <button type="button" className={iconButton} aria-label={`Remove ${thing} ${n}`} disabled={locked || count === 1 || !!active} onClick={onRemove}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>}
            </div>
          )}
        </div>
        {scene.assetId ? (
          <p className="text-[13px] text-fg-muted">{own ? `Your ${own.kind === "image" ? "photo" : "clip"}: ${own.name}` : "Your own photo or clip"}</p>
        ) : (
          <div>
            <label htmlFor={`${id}-p`} className="sr-only">{scene.plain ? "Words on" : "What happens in"} {name.toLowerCase()}</label>
            <textarea id={`${id}-p`} value={scene.prompt} maxLength={scene.plain ? MAX_CARD_TEXT : maxPrompt} rows={scene.plain ? 2 : 4} disabled={locked || !!active} onChange={(e) => onChange({ prompt: e.target.value })}
                      placeholder={scene.plain ? "Words on the card (optional)" : `What ${thing === "shot" ? "this shot shows" : "happens in this scene"}`} className="w-full resize-y rounded-lg border border-line bg-panel px-3 py-2 text-[13.5px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle focus:border-primary/60 disabled:opacity-70" />
          </div>
        )}
        {view?.problem && !active && <p role="alert" className="text-[12.5px] text-error">{view.problem}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          {!single && !fixed && (
            <div role="group" aria-label={`Length of scene ${n}`} className="mr-2 flex gap-1">
              {SCENE_SECONDS.map((s) => (
                <button key={s} type="button" aria-pressed={scene.seconds === s} disabled={locked || !!active} onClick={() => onChange({ seconds: s })}
                        className={`rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50 ${scene.seconds === s ? "border-primary/60 bg-primary/10 text-fg" : "border-line text-fg-muted hover:text-fg"}`}>{s} s</button>
              ))}
            </div>
          )}
          {active ? (
            <button type="button" className={cardButton} disabled={working || active.stage === "saving"} onClick={onCancel}>Cancel</button>
          ) : (
            <>
              {isAiScene(scene) && !noAi && (clip || view?.problem) && <button type="button" className={cardButton} disabled={locked || working || !scene.prompt.trim()} onClick={onRemake}>{clip ? "Remake" : "Try again"} · {credits} credits</button>}
              {!single && <button type="button" className={cardButton} disabled={locked} onClick={onPickOwn}>{scene.assetId ? "Replace" : "Use my photo or clip"}</button>}
              {!isAiScene(scene) && !noAi && <button type="button" className={cardButton} disabled={locked} onClick={() => onChange({ assetId: null, plain: undefined, ...(scene.plain ? { prompt: "" } : {}) })}>Use AI</button>}
              {fixed && !scene.plain && <button type="button" className={cardButton} disabled={locked} onClick={() => onChange({ assetId: null, plain: true, prompt: "" })}>Plain card</button>}
            </>
          )}
          <span className="ml-auto text-[12px] tabular-nums text-fg-subtle">{!isAiScene(scene) ? "Free" : clip ? "Made" : `${credits} credits`}</span>
        </div>
      </div>
    </li>
  );
}
