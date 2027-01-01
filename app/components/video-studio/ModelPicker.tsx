"use client";
import { Modal } from "@/app/components/ui/Modal";
import { PLAN_NAME, type TierId } from "@/lib/plans/tiers";
import { VIDEO_MODELS, getVideoModel } from "@/lib/models/videoModels";
import { HEADLINE_SECONDS, priceClip } from "@/lib/video-studio/pricing";
import { canUseModel, modelTier, type Prices } from "@/lib/video-studio/form";

// All six models on one full-screen page, each with what it's good at, its
// limits, plan and price, so the choice can be made without trying them.

export function ModelPicker({ open, onClose, value, tier, prices, unavailable, onPick, onLocked }: {
  open: boolean;
  onClose: () => void;
  value: string;
  tier: TierId;
  prices: Prices;
  unavailable: readonly string[];
  onPick: (id: string) => void;
  onLocked: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Choose a video model" variant="fullscreen">
      <ul className="mx-auto grid w-full max-w-5xl gap-3 px-4 pb-16 pt-8 sm:px-8 sm:grid-cols-2 lg:grid-cols-3">
        {VIDEO_MODELS.map((m) => {
          const off = unavailable.includes(m.id);
          const locked = !canUseModel(m, tier);
          const selected = m.id === value;
          const price = priceClip({ modelId: m.id, seconds: HEADLINE_SECONDS }, prices[m.id])!.credits;
          return (
            <li key={m.id}>
              <button
                type="button"
                disabled={off}
                aria-pressed={selected}
                onClick={() => { if (locked) { onLocked(); return; } onPick(m.id); onClose(); }}
                className={`flex h-full w-full flex-col gap-2 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-50 ${selected ? "border-primary/60 bg-primary/10" : "border-line bg-surface-1 hover:border-line-strong"}`}
              >
                <span className="flex w-full items-start justify-between gap-2">
                  <span className="text-[15px] font-semibold text-fg">{m.displayName}</span>
                  {locked && (
                    <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
                      {PLAN_NAME[modelTier(m)]} plan
                    </span>
                  )}
                </span>
                <span className="text-[13px] text-fg-muted">{off ? "Temporarily unavailable. Try another model." : m.bestFor}</span>
                <span className="text-[12px] text-fg-subtle">
                  Up to {Math.min(m.maxSeconds, 15)} seconds · {m.qualities.map((q) => q.label).join(", ")} · {m.endImage ? "start and end image" : "start image"}
                  {m.soundNote ? " · sound always on" : m.audioKey ? " · sound on or off" : ""}
                </span>
                <span className="mt-auto pt-1 text-[13px] font-semibold text-fg">{price} credits <span className="font-normal text-fg-subtle">for {HEADLINE_SECONDS} seconds</span></span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

export const modelName = (id: string) => getVideoModel(id)?.displayName ?? "AI video";
