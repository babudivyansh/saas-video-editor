"use client";

// Editor workspace layout (UI overhaul U0): region sizes and view switches
// that belong to the person, not the project, so they live in localStorage
// instead of the timeline doc. Hydrated after mount (skipHydration) so the
// server render and the first client render agree.
//
// useTimelineUi is the timeline's short-lived interaction state (blade tool,
// the snap line and the drag/trim readout) — never persisted.

import { create } from "zustand";
import { persist } from "zustand/middleware";

export const LAYOUT_LIMITS = {
  library: { min: 240, max: 420, def: 300 },
  inspector: { min: 260, max: 440, def: 320 },
  timeline: { min: 160, def: 300 },
} as const;

/** The timeline may take at most this share of the window height. */
export const TIMELINE_MAX_SHARE = 0.7;

export const clampSize = (v: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, v)));

type LayoutPrefs = {
  libraryWidth: number;
  inspectorWidth: number;
  /** null = the default height. */
  timelineHeight: number | null;
  /** Show lanes that have no clips (CapCut hides them). */
  showEmptyTracks: boolean;
  setLibraryWidth: (w: number) => void;
  setInspectorWidth: (w: number) => void;
  setTimelineHeight: (h: number | null) => void;
  setShowEmptyTracks: (on: boolean) => void;
  resetLayout: () => void;
};

const DEFAULTS = {
  libraryWidth: LAYOUT_LIMITS.library.def,
  inspectorWidth: LAYOUT_LIMITS.inspector.def,
  timelineHeight: null as number | null,
  showEmptyTracks: false,
};

export const useLayoutPrefs = create<LayoutPrefs>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setLibraryWidth: (w) => set({ libraryWidth: clampSize(w, LAYOUT_LIMITS.library.min, LAYOUT_LIMITS.library.max) }),
      setInspectorWidth: (w) => set({ inspectorWidth: clampSize(w, LAYOUT_LIMITS.inspector.min, LAYOUT_LIMITS.inspector.max) }),
      setTimelineHeight: (h) => set({ timelineHeight: h == null ? null : Math.max(LAYOUT_LIMITS.timeline.min, Math.round(h)) }),
      setShowEmptyTracks: (on) => set({ showEmptyTracks: on }),
      resetLayout: () => set({ ...DEFAULTS }),
    }),
    {
      name: "clipiro.editor.layout",
      version: 1,
      skipHydration: true,
      partialize: (s) => ({
        libraryWidth: s.libraryWidth,
        inspectorWidth: s.inspectorWidth,
        timelineHeight: s.timelineHeight,
        showEmptyTracks: s.showEmptyTracks,
      }),
    },
  ),
);

export type TimelineTool = "select" | "blade";

type TimelineUi = {
  tool: TimelineTool;
  /** Timeline time of the snap point while a drag is snapped, else null. */
  snapAt: number | null;
  /** Readout beside the pointer during a drag or trim. */
  dragTip: { x: number; y: number; text: string } | null;
  setTool: (t: TimelineTool) => void;
  setSnapAt: (t: number | null) => void;
  setDragTip: (tip: TimelineUi["dragTip"]) => void;
};

export const useTimelineUi = create<TimelineUi>()((set) => ({
  tool: "select",
  snapAt: null,
  dragTip: null,
  setTool: (tool) => set({ tool }),
  setSnapAt: (snapAt) => set((s) => (s.snapAt === snapAt ? s : { snapAt })),
  setDragTip: (dragTip) => set({ dragTip }),
}));
