import type { TierId } from "@/lib/plans/tiers";

// The six low-credit video models Video Studio offers, all through fal.
// Client-safe: the page reads its controls and prices from here, and the
// server validates against the same rows.
//
// Limits and prices were read from fal's published schemas and price pages on
// 2027-01-01. videoModels.test.ts pins them; re-read the schema before
// changing one. Always send duration and resolution: several models default to
// a longer or dearer clip (Kling: 10 s at 1080p; Happy Wan: 1080p).

export type VideoAspect = "9:16" | "16:9" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3" | "21:9" | "5:2";

export interface VideoQuality {
  id: "480p" | "720p" | "768p" | "1080p";
  label: string;
  /** The exact value fal expects ("768P" on MiniMax). */
  providerValue: string;
  usdPerSecond: number;
  /** Lowest plan that may pick it, when higher than the model's own. */
  minTier?: TierId;
}

export interface VideoModelEntry {
  id: string;
  displayName: string;
  provider: string;
  bestFor: string;
  /** Lowest tier first, as the image registry does. */
  allowedTiers: readonly TierId[];
  textEndpoint: string;
  imageEndpoint: string;
  minSeconds: number;
  maxSeconds: number;
  /** Longest clip when an end image is set (Omni interpolates up to 10 s). */
  maxSecondsWithEndImage?: number;
  aspects: readonly VideoAspect[];
  /** The start image sets the shape, so no ratio is sent with one. */
  imageSetsShape: boolean;
  qualities: readonly VideoQuality[];
  defaultQuality: VideoQuality["id"];
  startImageKey: "image_url" | "start_image_url";
  endImage: boolean;
  /** fal's input key for the sound switch; null when there is no setting. */
  audioKey: "generate_audio" | "audio" | null;
  soundNote?: string;
  /** Extra provider charge for each input image. */
  usdPerImage?: number;
  /** The model has fal's enable_safety_checker input (always sent as true). */
  safetyChecker: boolean;
  /** Smallest image side the provider accepts. */
  minImageSide?: number;
  /** Input image width/height limits, as [min, max]. */
  imageRatio?: readonly [number, number];
  /** 480p output is a draft that can be finished in 1080p. */
  draftFinish?: { endpoint: string; usdPerSecond: number };
  preview?: boolean;
}

const SIX: readonly VideoAspect[] = ["9:16", "16:9", "1:1", "4:3", "3:4", "21:9"];
const ALL: readonly TierId[] = ["free", "creator", "pro", "studio"];
const PAID: readonly TierId[] = ["creator", "pro", "studio"];
const PRO: readonly TierId[] = ["pro", "studio"];

export const VIDEO_MODELS: readonly VideoModelEntry[] = [
  {
    id: "grok-imagine-1.5-lite",
    displayName: "Grok Imagine 1.5 Lite",
    provider: "xAI",
    bestFor: "Cheapest first try",
    allowedTiers: ALL,
    textEndpoint: "xai/grok-imagine-video/v1.5/lite/text-to-video",
    imageEndpoint: "xai/grok-imagine-video/v1.5/lite/image-to-video",
    minSeconds: 1, maxSeconds: 15,
    aspects: ["9:16", "16:9", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9", "5:2"],
    imageSetsShape: true,
    qualities: [
      { id: "480p", label: "480p", providerValue: "480p", usdPerSecond: 0.02 },
      { id: "720p", label: "720p", providerValue: "720p", usdPerSecond: 0.03 },
    ],
    defaultQuality: "720p",
    startImageKey: "image_url",
    endImage: false,
    audioKey: "generate_audio",
    usdPerImage: 0.01,
    safetyChecker: true,
  },
  {
    id: "minimax-h3-max-turbo",
    displayName: "MiniMax H3 Max Turbo",
    provider: "MiniMax",
    bestFor: "Everyday clips, up to 1080p",
    allowedTiers: ALL,
    textEndpoint: "minimax/h3-max-turbo/text-to-video",
    imageEndpoint: "minimax/h3-max-turbo/image-to-video",
    minSeconds: 1, maxSeconds: 15,
    aspects: SIX,
    imageSetsShape: true,
    qualities: [
      { id: "480p", label: "480p", providerValue: "480P", usdPerSecond: 0.025 },
      { id: "768p", label: "768p", providerValue: "768P", usdPerSecond: 0.04 },
      { id: "1080p", label: "1080p", providerValue: "1080P", usdPerSecond: 0.08, minTier: "pro" },
    ],
    defaultQuality: "768p",
    startImageKey: "image_url",
    endImage: true,
    audioKey: "generate_audio",
    safetyChecker: true,
  },
  {
    id: "kling-4.5-preview",
    displayName: "Kling 4.5 Preview",
    provider: "Kling",
    bestFor: "Draft cheaply, then finish in 1080p",
    allowedTiers: PRO,
    textEndpoint: "kling/v4.5-preview/text-to-video",
    imageEndpoint: "kling/v4.5-preview/image-to-video",
    minSeconds: 3, maxSeconds: 45,
    aspects: SIX,
    imageSetsShape: true,
    qualities: [{ id: "480p", label: "480p draft", providerValue: "480p", usdPerSecond: 0.066 }],
    defaultQuality: "480p",
    startImageKey: "start_image_url",
    endImage: true,
    audioKey: null,
    safetyChecker: true,
    minImageSide: 300,
    imageRatio: [0.4, 2.5],
    draftFinish: { endpoint: "kling/v4.5-preview/draft-to-video", usdPerSecond: 0.246 },
    preview: true,
  },
  {
    id: "gemini-omni-flash-1.2",
    displayName: "Gemini Omni Flash 1.2",
    provider: "Google",
    bestFor: "1080p with sound",
    allowedTiers: PAID,
    textEndpoint: "google/gemini-omni-flash/v1.2/text-to-video",
    imageEndpoint: "google/gemini-omni-flash/v1.2/image-to-video",
    minSeconds: 3, maxSeconds: 15, maxSecondsWithEndImage: 10,
    aspects: ["9:16", "16:9"],
    imageSetsShape: false,
    qualities: [
      { id: "720p", label: "720p", providerValue: "720p", usdPerSecond: 0.0819 },
      { id: "1080p", label: "1080p", providerValue: "1080p", usdPerSecond: 0.1229, minTier: "pro" },
    ],
    defaultQuality: "720p",
    startImageKey: "image_url",
    endImage: true,
    audioKey: null,
    soundNote: "Sound is always included",
    safetyChecker: false,
  },
  {
    id: "muse-video-2",
    displayName: "Muse Video 2",
    provider: "Meta",
    bestFor: "Longer 720p clips",
    allowedTiers: PAID,
    textEndpoint: "meta/muse-video-2/text-to-video",
    imageEndpoint: "meta/muse-video-2/image-to-video",
    minSeconds: 4, maxSeconds: 30,
    aspects: SIX,
    imageSetsShape: false,
    qualities: [{ id: "720p", label: "720p", providerValue: "720p", usdPerSecond: 0.08 }],
    defaultQuality: "720p",
    startImageKey: "image_url",
    endImage: false,
    audioKey: null,
    safetyChecker: false,
  },
  {
    id: "happy-wan",
    displayName: "Happy Wan",
    provider: "Alibaba",
    bestFor: "Start and end frames with sound",
    allowedTiers: PAID,
    textEndpoint: "alibaba/happy-wan/text-to-video",
    imageEndpoint: "alibaba/happy-wan/image-to-video",
    minSeconds: 2, maxSeconds: 45,
    aspects: SIX,
    imageSetsShape: false,
    qualities: [
      { id: "480p", label: "480p", providerValue: "480p", usdPerSecond: 0.05 },
      // Normal price. fal halves it until 2027-01-14; credits never follow a sale.
      { id: "720p", label: "720p", providerValue: "720p", usdPerSecond: 0.1 },
    ],
    defaultQuality: "720p",
    startImageKey: "start_image_url",
    endImage: true,
    audioKey: "audio",
    safetyChecker: true,
  },
];

export const DEFAULT_VIDEO_MODEL_ID = "grok-imagine-1.5-lite";
export const VIDEO_RESULT_PATH = ["video.url"];

export function getVideoModel(id: string): VideoModelEntry | undefined {
  return VIDEO_MODELS.find((m) => m.id === id);
}

export function getVideoQuality(model: VideoModelEntry, id: string | undefined): VideoQuality | undefined {
  return model.qualities.find((q) => q.id === (id ?? model.defaultQuality));
}
