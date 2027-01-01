import { NextResponse } from "next/server";
import { getAllToolConfigs, TOOL_SERVICE } from "@/lib/tool-config";
import { IMAGE_MODELS } from "@/lib/models/imageModels";
import { EDIT_MODELS, PHOTO_EDIT_STARTING_CREDIT_COST } from "@/lib/models/editModels";
import { AUTOCLIP_PRICING_DEFAULTS } from "@/lib/autoclip-pricing";
import { AUDIO_RATE_LABEL } from "@/lib/audio-pricing";
import { VIDEO_MODELS } from "@/lib/models/videoModels";
import { VIDEO_STUDIO_LIVE } from "@/lib/video-studio/launch";
import { priceClip } from "@/lib/video-studio/pricing";
import { memoFor } from "@/lib/memo";
import { SUBTITLE_REMOVER_CREDIT_RANGE } from "@/lib/subtitle-remover-pricing";

// Public: live per-feature credit costs for the pricing page "what each feature
// costs" table. Reads the same admin-editable tool config used for billing.
const LABELS: Record<string, string> = {
  "audio-balancer": "Audio Balancer",
  "mp3-converter": "MP3 Converter",
  "video-compressor": "Video Compressor",
  "enhance-prompt": "Prompt Enhancer",
  "brainstormer": "AI Brainstormer",
  "cut-and-crop": "Cut & Crop",
  "subtitle-remover": "Subtitle Remover",
  ...(VIDEO_STUDIO_LIVE ? { "video-studio": "Video Studio (AI video)" } : {}),
  "image-generator": "AI Image Generator",
  "voiceover": "AI Voiceover",
  "vocal-remover": "Vocal Remover",
  "voice-changer": "AI Voice Changer",
  "enhance-speech": "Speech Enhancer",
  "youtube-downloader": "YouTube Downloader",
  "instagram-downloader": "Instagram Downloader",
  "background-remover": "Background Remover",
  "face-swap": "AI Face Swap",
  "photo-edit": "AI Photo Editor",
  "auto-clip": "Auto Clips",
  "clip-dub": "Clip Dubbing",
  "social-exec-report": "Social Tracker: Exec Report",
  "social-content-recs": "Social Tracker: Content Ideas",
  "social-caption": "Social Tracker: AI Caption",
  "social-post-narration": "Social Tracker: Post Insights",
  "social-kpi-explain": "Social Tracker: KPI Explainer",
};

// image-generator has multiple swappable models with wildly different costs —
// a single flat number understates what premium models actually cost, so it
// gets an additional min/max range; every other tool's shape is untouched.
const IMAGE_COSTS = IMAGE_MODELS.map(m => m.creditCost);
// Billed in Clip Minutes, not credits (2026-09-26 pricing model): shown with
// their own label and no credit figure.
const MINUTE_BILLED: Record<string, string> = {
  "auto-clip": "1 Clip Minute per minute of video",
};

// Priced by length in credits since 2026-09-26 (lib/audio-pricing.ts): a flat
// number would be wrong for every file but one, so these show their rate.
const VIDEO_CREDITS = VIDEO_MODELS.flatMap((m) => m.qualities.map((q) => priceClip({ modelId: m.id, quality: q.id, seconds: 5 })!.credits));
const RATE_LABELS: Record<string, string> = {
  ...AUDIO_RATE_LABEL,
  "video-studio": `${Math.min(...VIDEO_CREDITS)} to ${Math.max(...VIDEO_CREDITS)} credits for 5 seconds`,
};

const RANGES: Record<string, { min: number; max: number }> = {
  "image-generator": { min: Math.min(...IMAGE_COSTS), max: Math.max(...IMAGE_COSTS) },
  // Background removal at the bottom, Nano Banana Pro 4K at the top.
  "photo-edit": { min: PHOTO_EDIT_STARTING_CREDIT_COST, max: Math.max(...EDIT_MODELS.map((m) => m.hiRes?.creditCost ?? m.creditCost)) },
  // Marked-area mode on a short video up to AI erase on a 10-minute one (lib/subtitle-remover-pricing.ts).
  "subtitle-remover": SUBTITLE_REMOVER_CREDIT_RANGE,
  // Dubbing bills by duration rather than per run, so a single figure would be
  // misleading on the public page: a <=1-minute dub up to a 6-minute one, at the default per-minute rate.
  "clip-dub": { min: AUTOCLIP_PRICING_DEFAULTS.dubPerMinute, max: AUTOCLIP_PRICING_DEFAULTS.dubPerMinute * 6 },
};

const toolConfigs = memoFor(10_000, getAllToolConfigs);

export async function GET() {
  const cfg = await toolConfigs();
  const tools = Object.entries(cfg)
    // Only user-facing tools: internal billing keys (compile, editor-render,
    // voice-preview…) have no label and used to leak onto /pricing as raw slugs.
    .filter(([slug, c]) => c.enabled && slug in LABELS)
    .map(([slug, c]) => ({
      slug,
      label: LABELS[slug],
      service: TOOL_SERVICE[slug] ?? "",
      creditCost: slug in MINUTE_BILLED ? 0 : c.creditCost,
      creditCostMin: RANGES[slug]?.min,
      creditCostMax: RANGES[slug]?.max,
      ...(slug in MINUTE_BILLED ? { priceLabel: MINUTE_BILLED[slug] } : {}),
      ...(slug in RATE_LABELS ? { priceLabel: RATE_LABELS[slug] } : {}),
    }))
    .sort((a, b) => a.creditCost - b.creditCost || a.label.localeCompare(b.label));

  return NextResponse.json({ tools });
}
