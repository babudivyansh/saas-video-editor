"use client";

// The left panels' shared chrome: a title row with the UI-sound switch, the
// segmented tab bar (sliding pill via framer-motion layoutId — give each
// panel its own layoutId), and the animated screen wrapper that fades each
// tab's content in, with its rows following in a stagger (.editor-stagger in
// editor-theme.css).

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { playUiSound } from "../../hooks/useUiSound";

export interface PanelTab<T extends string> {
  id: T;
  label: string;
}

export function PanelHeader<T extends string>({
  title,
  tabs,
  value,
  onChange,
  layoutId,
}: {
  title: string;
  tabs?: PanelTab<T>[];
  value?: T;
  onChange?: (id: T) => void;
  layoutId?: string;
}) {
  // Round 2 (R2): one compact row. The rail already names the panel, so the
  // title is for screen readers when there are tabs; the UI-sound switch
  // moved to the inspector's project settings.
  return (
    <div className="sticky top-0 z-10 border-b border-editor-border bg-editor-panel/95 px-2.5 py-2 backdrop-blur">
      {tabs && value !== undefined && onChange ? (
        <>
          <h2 className="sr-only">{title}</h2>
          <div role="tablist" aria-label={title} className="flex rounded-[7px] bg-black/30 p-[3px]">
            {tabs.map((t) => {
              const active = t.id === value;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (!active) playUiSound("tab");
                    onChange(t.id);
                  }}
                  className={`editor-focus relative h-7 flex-1 whitespace-nowrap rounded-[5px] px-1 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                    active ? "text-editor-text" : "text-editor-text-muted hover:text-editor-text"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={layoutId ?? `${title}-tabs`}
                      transition={{ type: "spring", stiffness: 520, damping: 34 }}
                      className="absolute inset-0 rounded-[5px] bg-editor-card shadow-[0_1px_3px_rgba(0,0,0,0.4)]"
                    />
                  )}
                  <span className="relative">{t.label}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="px-1 text-[14px] font-semibold text-editor-text">{title}</p>
      )}
    </div>
  );
}

/** One tab's content: fades/slides in on every switch. Panels put
 *  .editor-stagger on their own root so their rows follow in a stagger. */
// Panels already shown once this session skip the entrance stagger (R1).
const seenScreens = new Set<string>();

export function PanelScreen({ screenKey, children, className = "" }: { screenKey: string; children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const [seen] = React.useState(() => seenScreens.has(screenKey));
  React.useEffect(() => {
    seenScreens.add(screenKey);
  }, [screenKey]);
  // No exit animation on purpose: the new tab mounts straight away (waiting
  // for the old one to fade out made every switch feel laggy).
  return (
    <motion.div
      key={screenKey}
      initial={reduce || seen ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
      className={`${seen ? "editor-seen" : ""} ${className}`}
    >
      {children}
    </motion.div>
  );
}

/** Small uppercase section label used inside panel screens. */
export function PanelSection({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-0.5">
        <p className="text-[12px] font-bold uppercase tracking-wide text-editor-text-muted">{title}</p>
        {aside}
      </div>
      {children}
    </section>
  );
}
