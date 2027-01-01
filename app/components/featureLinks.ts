// Single source of truth for the product's feature/tool links, mirrored from the
// dashboard (`app/dashboard/page.tsx`) and tools (`app/dashboard/tools/page.tsx`)
// pages. Both the navbar Features dropdown and the footer import these so the
// two surfaces always list the full, identical feature set.
//
// Each tool has two destinations:
//   `href`  — the tool itself, inside the gated app.
//   `slug`  — its public marketing page at /tools/<slug>.
//
// Public surfaces (navbar, footer, homepage ToolShowcase) must link to the
// slug. Sending a logged-out visitor to `href` bounces them to /login via
// proxy.ts, and /dashboard/ is disallowed in robots.ts, so those links were
// both a dead end and invisible to search.

import { VIDEO_STUDIO_LIVE } from "@/lib/video-studio/launch";

export interface FeatureLink {
  title: string;
  desc: string;
  href: string;
  /** Public marketing page → /tools/<slug>. Slugs are unique across all three lists. */
  slug: string;
  category: ToolCategory;
  /** Glyph name, resolved to an SVG by app/components/toolIcons.tsx. A string,
   * not JSX, because proxy.ts imports this file. */
  icon: ToolIcon;
  /** Section on the in-app AI Tools hub (/dashboard/tools). Omitted = not on
   * the hub: AutoClip and the Editor are first-class nav items instead. */
  appGroup?: AppToolGroup;
  /** Key into TOOL_COSTS (lib/tool-costs.ts) for the hub's credit badge, where
   * it differs from the slug. The image generator has no key: its price is
   * per-model (IMAGE_GENERATOR_STARTING_CREDIT_COST). */
  costKey?: string;
  /** Position in Home's AI Tools strip (lower first). Omitted = not shown. */
  homeRank?: number;
  external?: boolean;
}

export type ToolIcon =
  | "scissors" | "editor" | "crop" | "image" | "mic" | "face" | "eraser" | "wave"
  | "music" | "sparkle" | "subs" | "bulb" | "balance" | "compress" | "note"
  | "youtube" | "instagram";

/** In-app grouping, finer than the public ToolCategory (video/ai/free). */
export type AppToolGroup = "video" | "audio" | "image" | "writing" | "free";

/** Hub section order. */
export const APP_TOOL_GROUPS: AppToolGroup[] = ["video", "audio", "image", "writing", "free"];

export type ToolCategory = "video" | "ai" | "free";

export const CATEGORY_LABELS: Record<ToolCategory, string> = {
  video: "Video Tools",
  ai: "AI Tools",
  free: "Free Tools",
};

// Free tools (no credits; a daily limit). The downloaders cost a credit, so
// they sit with the video tools now — they were listed here as free.
export const FREE_FEATURES: FeatureLink[] = [
  { title: "Audio Balancer", desc: "Fix one-sided audio or even out loudness", href: "/dashboard/tools/free/audio-balancer", slug: "audio-balancer", icon: "balance", appGroup: "free", category: "free" },
  { title: "Video Compressor", desc: "Shrink video files for sharing", href: "/dashboard/tools/free/video-compressor", slug: "video-compressor", icon: "compress", appGroup: "free", category: "free" },
  { title: "MP3 Converter", desc: "Convert any media file to MP3", href: "/dashboard/tools/free/mp3-converter", slug: "mp3-converter", icon: "note", appGroup: "free", category: "free" },
  { title: "YouTube Downloader", desc: "Import your YouTube videos to clip", href: "/dashboard/tools/youtube-downloader", slug: "youtube-downloader", icon: "youtube", appGroup: "video", category: "video" },
  { title: "Instagram Downloader", desc: "Import your Reels, posts & IGTV", href: "/dashboard/tools/instagram-downloader", slug: "instagram-downloader", icon: "instagram", appGroup: "video", category: "video" },
];

// Video creation workflows (faceless videos, clipping, editing).
export const VIDEO_TOOLS: FeatureLink[] = [
  { title: "Video Editor", desc: "Multi-track timeline editor in your browser", href: "/dashboard/editor", slug: "video-editor", icon: "editor", category: "video" },
  { title: "Clipiro AutoClip", desc: "Long videos into viral clips, automatically", href: "/dashboard/create/auto-clip", slug: "auto-clip", icon: "scissors", category: "video" },
  // Auto Edit's public name. Like AutoClip it has its own page, not a hub card in the AI Tools grid.
  { title: "Clipiro Autopilot", desc: "Your raw take, edited into a finished Reel", href: "/dashboard/auto-edit", slug: "autopilot", icon: "sparkle", category: "video" },
  { title: "Cut & Crop", desc: "Trim & stitch clips ready to edit", href: "/dashboard/cut-and-crop", slug: "cut-and-crop", icon: "crop", appGroup: "video", homeRank: 1, category: "video" },
  { title: "Caption Studio", desc: "Caption templates, edited word by word", href: "/dashboard/captions", slug: "caption-studio", icon: "subs", appGroup: "video", costKey: "editor-render", category: "video" },
];

// AI tools (single-purpose generators / enhancers).
/** In every list once lib/video-studio/launch.ts is flipped. */
export const VIDEO_STUDIO_TOOL: FeatureLink = { title: "Video Studio", desc: "AI video clips, long videos and news from your words", href: "/dashboard/tools/video-studio", slug: "ai-video-generator", icon: "editor", appGroup: "video", costKey: "video-studio", homeRank: 0, category: "ai" };

export const AI_TOOLS: FeatureLink[] = [
  ...(VIDEO_STUDIO_LIVE ? [VIDEO_STUDIO_TOOL] : []),
  { title: "AI Image Generator", desc: "High-quality AI images in seconds", href: "/dashboard/tools/image-generator", slug: "ai-image-generator", icon: "image", appGroup: "image", homeRank: 5, category: "ai" },
  { title: "AI Voiceover", desc: "Lifelike voiceovers · 200+ voices", href: "/dashboard/tools/voiceover", slug: "ai-voiceover", icon: "mic", appGroup: "audio", costKey: "voiceover", homeRank: 4, category: "ai" },
  { title: "AI Face Swap", desc: "Swap faces in photos", href: "/dashboard/tools/face-swap", slug: "ai-face-swap", icon: "face", appGroup: "video", costKey: "face-swap", category: "ai" },
  { title: "AI Photo Editor", desc: "Edit any photo by typing what to change", href: "/dashboard/tools/photo-edit", slug: "ai-photo-editor", icon: "sparkle", appGroup: "image", costKey: "photo-edit", category: "ai" },
  { title: "Background Remover", desc: "Remove image backgrounds", href: "/dashboard/tools/background-remover", slug: "background-remover", icon: "eraser", appGroup: "image", homeRank: 6, category: "ai" },
  { title: "AI Voice Changer", desc: "Change any voice with AI", href: "/dashboard/tools/voice-changer", slug: "ai-voice-changer", icon: "wave", appGroup: "audio", costKey: "voice-changer", homeRank: 2, category: "ai" },
  { title: "AI Vocal Remover", desc: "Strip vocals from audio or video", href: "/dashboard/tools/vocal-remover", slug: "ai-vocal-remover", icon: "music", appGroup: "audio", costKey: "vocal-remover", category: "ai" },
  { title: "AI Speech Enhancer", desc: "Clean up & enhance any audio", href: "/dashboard/tools/enhance-speech", slug: "ai-speech-enhancer", icon: "sparkle", appGroup: "audio", costKey: "enhance-speech", category: "ai" },
  { title: "Subtitle Remover", desc: "Remove burned-in subtitles with AI", href: "/dashboard/tools/subtitle-remover", slug: "subtitle-remover", icon: "subs", appGroup: "video", homeRank: 3, category: "ai" },
  { title: "AI Brainstormer", desc: "Viral content ideas for your niche", href: "/dashboard/tools/brainstormer", slug: "ai-brainstormer", icon: "bulb", appGroup: "writing", costKey: "brainstormer", category: "ai" },
];

/**
 * A resolved link ready to render. Tools become one of these via `toNavLink`
 * (public page) or `toAppNavLink` (in-app destination); RESOURCES already are.
 */
export interface NavLink {
  title: string;
  desc: string;
  href: string;
  external?: boolean;
}

// Resources (non-feature links shown in the navbar dropdown). These are already
// public pages, so they have no slug of their own.
export const RESOURCES: NavLink[] = [
  { title: "Affiliate Program", desc: "Earn 20% recurring on every paid referral", href: "/affiliate-program" },
  { title: "Community Discord", desc: "Get support & connect with fellow creators", href: "/discord", external: true },
];

/** Every tool, in the order the site presents them. */
export const ALL_TOOLS: FeatureLink[] = [...VIDEO_TOOLS, ...AI_TOOLS, ...FREE_FEATURES];

/** Tools on the in-app AI Tools hub, in registry order. */
export const HUB_TOOLS: FeatureLink[] = ALL_TOOLS.filter((tool) => tool.appGroup);

/** Home's AI Tools strip. */
export const HOME_TOOLS: FeatureLink[] = ALL_TOOLS
  .filter((tool) => tool.homeRank != null)
  .sort((a, b) => a.homeRank! - b.homeRank!);

export function getToolBySlug(slug: string): FeatureLink | undefined {
  return ALL_TOOLS.find((tool) => tool.slug === slug);
}

/** The public marketing page for a tool. */
export function toolPath(tool: FeatureLink): string {
  return `/tools/${tool.slug}`;
}

/** For public surfaces — navbar, footer, homepage. Points at the marketing page. */
export function toNavLink(tool: FeatureLink): NavLink {
  return { title: tool.title, desc: tool.desc, href: toolPath(tool) };
}

/** For in-app surfaces — the dashboard header and command palette. */
export function toAppNavLink(tool: FeatureLink): NavLink {
  return { title: tool.title, desc: tool.desc, href: tool.href };
}

/**
 * Maps an in-app tool path back to its public page, so proxy.ts can send a
 * logged-out visitor to the marketing page instead of a bare login form.
 * Matches the longest href first — /dashboard/tools/free/audio-balancer must
 * not be shadowed by a shorter prefix.
 */
export function publicPathForAppPath(pathname: string): string | undefined {
  const match = [...ALL_TOOLS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((tool) => pathname === tool.href || pathname.startsWith(`${tool.href}/`));
  return match ? toolPath(match) : undefined;
}
