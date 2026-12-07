import { Button } from "@/app/components/ui/Button";
import { Icon, type IconName } from "./icons";

export interface LiveFeed {
  hook?: { title: string | null; text: string | null; moved: boolean };
  cuts?: { pauses: number; fillers: number; retakes: number };
  broll?: { prompt: string; ready: boolean }[];
  finishing?: { music: boolean; grade: boolean };
}

const STAGES: { id: string; label: string; icon: IconName }[] = [
  { id: "transcribing", label: "Listening", icon: "listen" },
  { id: "planning", label: "Planning", icon: "plan" },
  { id: "broll", label: "Making B-roll", icon: "broll" },
  { id: "assembling", label: "Assembling", icon: "assemble" },
  { id: "rendering", label: "Rendering", icon: "render" },
];

/** Step 3: the stages as a track, what the AI has decided so far, and the draft as soon as there is one. */
export function EditingScreen({ stage, progress, live, draftUrl, long, onNewEdit }: {
  stage: string | null;
  progress: number;
  live: LiveFeed | undefined;
  draftUrl: string | null;
  long: boolean;
  onNewEdit: () => void;
}) {
  const active = Math.max(0, STAGES.findIndex((s) => s.id === stage));
  const brollReady = live?.broll?.filter((b) => b.ready).length ?? 0;
  const nothingYet = !live?.hook && !live?.cuts;
  return (
    <section className="mt-6 flex flex-col gap-6">
      <ol aria-label="Progress" className="grid grid-cols-5">
        {STAGES.map((s, i) => {
          const done = i < active, on = i === active;
          return (
            <li key={s.id} className="relative flex flex-col items-center gap-2.5">
              {i > 0 && <span aria-hidden className={`absolute right-1/2 top-6 h-0.5 w-full ${done || on ? "bg-emerald-bright" : "bg-line-strong"}`} />}
              <span className={`relative z-10 flex h-12 w-12 items-center justify-center rounded-full border-2 ${done ? "border-emerald-bright bg-emerald-bright text-canvas" : on ? "border-emerald-bright bg-tint-emerald text-emerald-bright ring-4 ring-emerald-bright/15" : "border-line-strong bg-panel text-fg-subtle"}`}>
                <Icon name={done ? "check" : s.icon} className="h-5 w-5" strokeWidth={2} />
              </span>
              <span className={`text-center text-[13px] ${on ? "font-bold text-fg" : done ? "text-fg" : "text-fg-subtle"}`}>
                {s.label}{on && <span className="sr-only"> (in progress)</span>}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-start gap-6">
        <div aria-live="polite" className="grid min-w-0 flex-[999_1_520px] grid-cols-1 gap-3.5 sm:grid-cols-2">
          {nothingYet && (
            <div className="flex items-center gap-3 rounded-[22px] border border-line bg-panel p-5 text-sm text-fg-muted sm:col-span-2">
              <span className="animate-pulse text-emerald-bright"><Icon name="listen" /></span>
              Listening to your video. Each decision shows up here as it&rsquo;s made.
            </div>
          )}
          {live?.hook && (live.hook.text || live.hook.title) && (
            <div className="flex items-center gap-4 rounded-[22px] border border-info/40 bg-panel p-5 sm:col-span-2">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-info/15 text-info"><Icon name="hook" className="h-5 w-5" strokeWidth={2} /></span>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-info">Hook found{live.hook.moved ? " · moved to the first second" : ""}</p>
                {live.hook.text && <p className="mt-1 text-xl font-bold text-fg">&ldquo;{live.hook.text}&rdquo;</p>}
                {live.hook.title && <p className="mt-1 text-sm text-fg-muted">On-screen title: <span className="text-fg">{live.hook.title}</span></p>}
              </div>
            </div>
          )}
          {live?.cuts && (
            <div className="flex flex-col gap-3 rounded-[22px] border border-line bg-panel p-5">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-error"><Icon name="cuts" className="h-4 w-4" strokeWidth={2} />Trimmed</p>
              <div className="grid grid-cols-3 gap-2">
                {[{ n: live.cuts.pauses, label: "pauses" }, { n: live.cuts.fillers, label: "“um”s" }, { n: live.cuts.retakes, label: live.cuts.retakes === 1 ? "retake" : "retakes" }].map((c) => (
                  <div key={c.label} className="rounded-2xl bg-surface-3 p-3"><p className="text-2xl font-extrabold text-fg">{c.n}</p><p className="text-xs text-fg-muted">{c.label}</p></div>
                ))}
              </div>
            </div>
          )}
          {live?.broll && live.broll.length > 0 && (
            <div className="flex flex-col gap-3 rounded-[22px] border border-line bg-panel p-5">
              <p className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-success"><span className="flex items-center gap-2"><Icon name="broll" className="h-4 w-4" strokeWidth={2} />AI B-roll</span><span className="font-semibold normal-case text-fg-muted">{brollReady} of {live.broll.length} ready</span></p>
              <ul className="grid grid-cols-2 gap-2">
                {live.broll.map((b, i) => (
                  <li key={i} className={`flex aspect-[16/10] flex-col justify-end rounded-xl border p-2 text-[11px] leading-snug ${b.ready ? "border-emerald-bright/40 bg-tint-emerald text-fg" : "border-dashed border-line-strong bg-surface-3 text-fg-muted"}`}>
                    {!b.ready && <span aria-hidden className="mb-auto h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-emerald-bright" />}
                    <span className="line-clamp-2">{b.prompt}</span>
                    <span className="sr-only">{b.ready ? "ready" : "drawing"}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {live?.finishing && (live.finishing.music || live.finishing.grade) && (
            <div className="flex flex-wrap items-center gap-4 rounded-[22px] border border-line bg-panel p-5 sm:col-span-2">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-warning"><Icon name="music" className="h-4 w-4" strokeWidth={2} />Finishing</p>
              {live.finishing.music && (
                <span className="flex items-center gap-2 text-sm text-fg-muted">
                  <span aria-hidden className="flex h-6 items-center gap-0.5">{Array.from({ length: 18 }, (_, i) => <span key={i} className="w-1 rounded-sm bg-warning/70" style={{ height: `${30 + Math.abs(Math.sin(i * 0.9)) * 70}%` }} />)}</span>
                  Music dips under your voice
                </span>
              )}
              {live.finishing.grade && <span className="flex items-center gap-2 text-sm text-fg-muted"><Icon name="colour" className="h-4 w-4" />Colour grade</span>}
            </div>
          )}
        </div>

        <aside className="flex flex-[1_1_280px] flex-col items-center gap-3 lg:max-w-[320px]">
          <div className={`relative w-full overflow-hidden border border-line-strong bg-surface-3 ${long ? "aspect-video rounded-2xl" : "aspect-[9/16] max-w-[270px] rounded-[26px]"}`}>
            {draftUrl ? (
              <video src={draftUrl} controls playsInline className="absolute inset-0 h-full w-full bg-canvas object-contain" />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                <span aria-hidden className="h-10 w-10 animate-spin rounded-full border-4 border-line-strong border-t-emerald-bright" />
                <span className="text-xs text-fg-subtle">A quick draft appears here before the full video is done</span>
              </div>
            )}
            {draftUrl && <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-canvas/75 px-2.5 py-1 text-[11px] font-bold text-fg-muted">Draft · lower quality</span>}
          </div>
          <div className="h-2 w-full max-w-[270px] overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Edit progress">
            <div className="h-full rounded-full bg-emerald-bright transition-[width] duration-700" style={{ width: `${progress}%` }} />
          </div>
          <p className="flex items-center gap-2 text-sm text-fg-muted"><Icon name="bell" className="h-4 w-4" />{progress}% · safe to leave, we notify you</p>
          <Button type="button" variant="secondary" onClick={onNewEdit}>Edit another video</Button>
        </aside>
      </div>
    </section>
  );
}
