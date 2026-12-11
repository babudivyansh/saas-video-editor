"use client";
import { useState } from "react";
import { PROMPT_TEMPLATES, getStylePreset, type PromptTemplate } from "@/lib/image-studio/presets";

// Ideas to start from, shown on the empty stage. Picking one fills the prompt,
// shape and style; nothing runs until the user presses Generate.

const CATEGORIES = ["All", ...Array.from(new Set(PROMPT_TEMPLATES.map((t) => t.category)))] as const;

export function PromptGallery({ onPick }: { onPick: (t: PromptTemplate) => void }) {
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]>("All");
  const list = cat === "All" ? PROMPT_TEMPLATES : PROMPT_TEMPLATES.filter((t) => t.category === cat);

  return (
    <section aria-labelledby="prompt-gallery-heading" className="flex flex-1 flex-col gap-3 rounded-xl border border-dashed border-line-strong bg-surface-1 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="prompt-gallery-heading" className="text-[15px] font-semibold text-fg">Start from an idea</h2>
          <p className="text-[12.5px] text-fg-muted">Pick one to fill in the prompt, then change anything. Prompts in Hindi and other languages work too.</p>
        </div>
      </div>
      <div role="group" aria-label="Idea categories" className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)}
                  className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${cat === c ? "border-primary/60 bg-primary/10 text-fg" : "border-line text-fg-muted hover:text-fg"}`}>
            {c}
          </button>
        ))}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {list.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onPick(t)}
              className="flex h-full w-full flex-col gap-1 rounded-xl border border-line bg-panel p-3 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-fg">{t.title}</span>
                <span className="text-[11px] text-fg-subtle">{t.ratio}{t.styleId ? ` · ${getStylePreset(t.styleId)?.label}` : ""}</span>
              </span>
              <span className="line-clamp-2 text-[12px] text-fg-muted">{t.prompt}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
