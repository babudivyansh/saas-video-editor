// Shared tab vocabulary for the Properties panel — one id/label/icon per
// concern, reused across clip types. Each clip type only lists the tabs it
// actually has content for (see PropertiesPanelShell.tsx).

import { SlidersHorizontal, Move, Wand2, Sparkles, Volume2, Layers, Bot, Highlighter, Gauge } from "lucide-react";
import type { TabItem } from "../ui";

const TAB_DEFS: Record<string, Omit<TabItem, "id">> = {
  basic: { label: "Basic", icon: <SlidersHorizontal className="h-4 w-4" /> },
  transform: { label: "Transform", icon: <Move className="h-4 w-4" /> },
  adjust: { label: "Adjust", icon: <Wand2 className="h-4 w-4" /> },
  animation: { label: "Animation", icon: <Sparkles className="h-4 w-4" /> },
  audio: { label: "Audio", icon: <Volume2 className="h-4 w-4" /> },
  effects: { label: "Effects", icon: <Layers className="h-4 w-4" /> },
  ai: { label: "AI", icon: <Bot className="h-4 w-4" /> },
  highlight: { label: "Highlight", icon: <Highlighter className="h-4 w-4" /> },
};

function items(ids: string[]): TabItem[] {
  return ids.map((id) => ({ id, ...TAB_DEFS[id] }));
}

// The video "animation" tab holds playback, speed and fades: named Speed.
// "ai": Phase 7 AI video tools (AiVideoCard.tsx).
export const VIDEO_TAB_ITEMS = items(["basic", "transform", "animation", "adjust", "audio", "effects", "ai"]).map((t) =>
  t.id === "animation" ? { ...t, label: "Speed", icon: <Gauge className="h-4 w-4" /> } : t,
);
export const OVERLAY_TAB_ITEMS = items(["basic", "transform", "animation", "audio", "ai"]);
export const TEXT_TAB_ITEMS = items(["basic", "adjust", "transform", "animation", "ai"]);
export const IMAGE_TAB_ITEMS = items(["basic", "transform", "animation"]);
// No "ai" tab here — all 8 caption AI actions (fix grammar, remove filler
// words, etc.) are whole-track operations, so they live once on the left
// Caption panel instead of being duplicated per-cue.
export const CAPTION_TAB_ITEMS = items(["basic", "highlight", "transform", "adjust", "animation"]);
