// Landing page card for Clipiro Autopilot (Auto Edit) — a "Coming soon"
// promotion until the launch switch flips (lib/auto-edit/launch.ts), then
// the same card says "New" and links to the tool. Copy: lib/campaigns/autopilot.ts.
// The picture is real footage (public/tools/autopilot-hero.webp), shared with
// the email and the /tools/autopilot page.

import Image from "next/image";
import Link from "next/link";
import Reveal from "@/app/components/Reveal";
import ShowcaseGlow from "@/app/components/marketing/ShowcaseGlow";
import { CheckIcon, ArrowRightIcon } from "@/app/components/landing/icons";
import { AUTOPILOT } from "@/lib/campaigns/autopilot";
import { TOOL_IMAGES } from "@/app/tools/toolImages";
import { signupHref } from "@/lib/safe-redirect";

const HERO = TOOL_IMAGES.autopilot.primary;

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
                    href={signupHref("/dashboard/auto-edit")}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-primary px-6 text-sm font-bold text-on-primary no-underline transition-colors hover:bg-primary-hover"
                  >
                    {AUTOPILOT.cta}
                    <ArrowRightIcon className="h-4 w-4" />
                  </Link>
                  <Link href={AUTOPILOT.page} className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-deep no-underline hover:text-brand-dark">
                    See how it works
                    <ArrowRightIcon className="h-4 w-4" />
                  </Link>
                </div>
              </div>
              {/* The same real-footage art as the email and /tools/autopilot. */}
              <Link href={AUTOPILOT.page} className="self-center overflow-hidden rounded-[18px]" aria-label="See how Clipiro Autopilot works">
                <Image src={HERO.src} alt={HERO.alt} width={HERO.width} height={HERO.height} placeholder="blur" blurDataURL={HERO.blurDataURL} sizes="(min-width: 1024px) 560px, 100vw" className="h-auto w-full" />
              </Link>
            </div>
          </ShowcaseGlow>
        </Reveal>
      </div>
    </section>
  );
}
