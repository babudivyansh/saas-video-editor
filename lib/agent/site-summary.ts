import { FREE_TIER_MONTHLY_BONUS_MINUTES, FREE_TIER_SIGNUP_MINUTES, PLAN_NAME, PURCHASABLE_TIER_ORDER, TIER_LABEL } from "@/lib/plans/tiers";

// The opening of both /llms.txt and the homepage's Markdown version.
const BASE = "https://clipiro.com";

export function siteSummaryLines(): string[] {
  const plans = PURCHASABLE_TIER_ORDER.map((t) => TIER_LABEL[t]).join(", ");
  return [
    "# Clipiro",
    "",
    "> Clipiro is a browser-based AI video tool for creators. Its main product, AutoClip, turns long videos (podcasts, interviews, streams, webinars) into short vertical clips with captions for YouTube Shorts, Instagram Reels and Facebook. Around it sit AI tools (image generation, voiceover, voice changing, speech enhancement, background and subtitle removal) and free utilities.",
    "",
    // The free tier is named from PLAN_NAME, not typed: it was renamed Free →
    // Starter (#472) and this line kept saying "Free" afterwards.
    `- Plans: ${PLAN_NAME.free} (free), ${plans}. ${PLAN_NAME.free} needs no card: new accounts get ${FREE_TIER_SIGNUP_MINUTES} Clip Minutes at signup, then ${FREE_TIER_MONTHLY_BONUS_MINUTES} watermarked AutoClip minutes a month.`,
    "- AutoClip is billed in Clip Minutes: one minute per minute of source video, however many clips it produces.",
    "- Other AI tools spend credits from one shared balance; the free utilities spend nothing.",
    "- Every paid plan includes a commercial license and exports without a watermark.",
    `- Current prices: ${BASE}/pricing`,
    `- For AI agents: a public, read-only MCP server at ${BASE}/mcp (site search, tool list, live prices; no sign-in)`,
  ];
}
