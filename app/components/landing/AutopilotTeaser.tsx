// Landing page card for Clipiro Autopilot (Auto Edit) — a "Coming soon"
// promotion until the launch switch flips (lib/auto-edit/launch.ts), then
// the same card says "New" and links to the tool. Copy: lib/campaigns/autopilot.ts.
// The visual is drawn in CSS (a raw take with its pauses → the finished
// vertical edit), so it needs no image and stays sharp at any size.

import Link from "next/link";
import Reveal from "@/app/components/Reveal";
import ShowcaseGlow from "@/app/components/marketing/ShowcaseGlow";
import { CheckIcon, ArrowRightIcon } from "@/app/components/landing/icons";
import { AUTOPILOT } from "@/lib/campaigns/autopilot";

/** Kept / cut pieces of the raw take (widths in %), for the timeline strip. */
const TAKE: { w: number; cut?: boolean }[] = [
  { w: 9 }, { w: 4, cut: true }, { w: 14 }, { w: 6, cut: true }, { w: 11 }, { w: 3, cut: true },
  { w: 16 }, { w: 7, cut: true }, { w: 12 }, { w: 4, cut: true }, { w: 14 },
];
const LAYERS = ["Cuts", "Captions", "Zooms", "B-roll", "Music", "Colour"];

function Badge() {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-primary">
      <span aria-hidden="true" className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
      </span>
      {AUTOPILOT.badge}
    </span>
  );
}

function Visual() {
  return (
    <div aria-hidden="true" className="relative flex flex-col gap-6 self-center rounded-[18px] border border-card-border bg-surface-1 p-5 sm:p-7">
      {/* The raw take: kept pieces and the pauses/retakes Autopilot removes. */}
      <div>
        <div className="flex items-center justify-between text-xs font-semibold text-fg-muted">
          <span>Your raw take</span>
          <span className="font-mono">2:41</span>
        </div>
        <div className="mt-2 flex h-9 gap-[3px] overflow-hidden rounded-lg">
          {TAKE.map((p, i) => (
            <span
              key={i}
              style={{ width: `${p.w}%` }}
              className={p.cut ? "rounded-[3px] bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(255_255_255/0.08)_4px_8px)] ring-1 ring-inset ring-line" : "rounded-[3px] bg-surface-3"}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-fg-subtle">Pauses, ums and the retake, cut</p>
      </div>

      <div className="flex items-center gap-5">
        {/* The finished vertical edit. */}
        <div className="relative aspect-[9/16] w-[38%] max-w-[170px] shrink-0 overflow-hidden rounded-[18px] border border-line-strong bg-gradient-to-b from-surface-3 to-surface-1">
          <span className="absolute left-1/2 top-[18%] w-[86%] -translate-x-1/2 text-center text-[11px] font-black uppercase leading-tight text-fg sm:text-xs">
            One trick that saved me <span className="text-primary">10 hours</span>
          </span>
          <span className="absolute bottom-[22%] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-fg px-2 py-0.5 text-[10px] font-extrabold text-bg">
            every <span className="underline decoration-primary decoration-2 underline-offset-2">single</span> week
          </span>
          <span className="absolute inset-x-2 top-2 h-[3px] overflow-hidden rounded-full bg-line">
            <span className="block h-full w-2/3 rounded-full bg-primary" />
          </span>
          <span className="absolute bottom-2 right-2 font-mono text-[10px] text-fg-muted">0:48</span>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-xs font-semibold text-fg-muted">Your finished edit</span>
          <div className="flex flex-wrap gap-1.5">
            {LAYERS.map((l) => (
              <span key={l} className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-fg">
                <CheckIcon className="h-3 w-3 text-primary" />
                {l}
              </span>
            ))}
          </div>
          <span className="text-xs text-fg-subtle">Reels, Shorts, TikTok or 16:9 YouTube</span>
        </div>
      </div>
    </div>
  );
}

export default function AutopilotTeaser() {
  return (
    <section id="autopilot" aria-labelledby="autopilot-title" className="scroll-mt-20 font-sans">
      <div className="mx-auto w-full max-w-[80rem] px-4 py-10 md:px-10 lg:py-14">
        <Reveal>
          <ShowcaseGlow radius="rounded-[24px]" inset="-inset-2">
            <div className="grid gap-8 overflow-hidden rounded-[24px] border border-card-border bg-panel p-6 shadow-card sm:p-9 lg:grid-cols-[1.05fr_1fr] lg:gap-12">
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center gap-3">
                  <Badge />
                  <span className="text-xs font-bold uppercase tracking-widest text-brand-deep">{AUTOPILOT.fullName}</span>
                </div>
                <h2 id="autopilot-title" className="mt-4 text-3xl font-extrabold leading-tight text-ink md:text-[44px]">
                  {AUTOPILOT.headline}
                </h2>
                <p className="mt-3 text-base leading-relaxed text-ink-soft md:text-lg">{AUTOPILOT.subhead}</p>
                <ul className="mt-6 space-y-2.5">
                  {AUTOPILOT.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2.5 text-sm text-ink md:text-[15px]">
                      <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
                        <CheckIcon className="h-3 w-3" />
                      </span>
                      {b}
                    </li>
                  ))}
                </ul>
                <ol className="mt-7 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm font-semibold text-ink" aria-label="How it works">
                  {AUTOPILOT.steps.map((s, i) => (
                    <li key={s} className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-extrabold text-on-primary">{i + 1}</span>
                      {s}
                      {i < AUTOPILOT.steps.length - 1 && <ArrowRightIcon className="h-4 w-4 text-ink-soft" />}
                    </li>
                  ))}
                </ol>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link
                    href="/dashboard/auto-edit"
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-primary px-6 text-sm font-bold text-on-primary no-underline transition-colors hover:bg-primary-hover"
                  >
                    {AUTOPILOT.cta}
                    <ArrowRightIcon className="h-4 w-4" />
                  </Link>
                  <span className="text-sm text-ink-soft">
                    {AUTOPILOT.live ? "Included on every plan, Free too" : "Take a look now. We’ll email you the day it opens."}
                  </span>
                </div>
              </div>
              <Visual />
            </div>
          </ShowcaseGlow>
        </Reveal>
      </div>
    </section>
  );
}
