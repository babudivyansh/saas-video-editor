// Clipiro Autopilot (the product name for Auto Edit, chosen 2026-12-08) —
// the pre-launch "Coming soon" promotion: the landing page card
// (components/landing/AutopilotTeaser.tsx) and the site-wide ticker
// (components/campaign/SiteLaunchTicker.tsx). Both flip from "Coming soon"
// to "New" on their own when Auto Edit's launch switch is turned on
// (lib/auto-edit/launch.ts), so launching needs no copy change here.
// The matching emails live in docs/campaigns/autopilot-*.json.

import { AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";

export const AUTOPILOT = {
  name: "Autopilot",
  fullName: "Clipiro Autopilot",
  live: AUTO_EDIT_LIVE,
  /** Where the promo sends people: the card's anchor before launch, the tool after. */
  href: AUTO_EDIT_LIVE ? "/dashboard/auto-edit" : "/tools/autopilot",
  /** The product page: what it does, the styles, pricing and FAQs. */
  page: "/tools/autopilot",
  badge: AUTO_EDIT_LIVE ? "New" : "Coming soon",
  headline: "Put your video on Autopilot",
  subhead:
    "Drop in one raw take. Autopilot cuts the pauses and retakes, adds captions, zooms, B-roll, music and colour, and hands you a finished Reel or YouTube video. You approve the plan; it does the editing.",
  bullets: [
    "Cuts silences, ums and flubbed lines, and opens on your strongest line",
    "10 trending edit styles: flash cuts, whip-pans, speed ramps, text behind you",
    "AI B-roll, royalty-free music, colour correction and clean voice",
    "Ask for changes in plain words: “more zooms”, “cut the pricing part”",
  ],
  steps: ["Drop your take", "Approve the plan", "Post the edit"],
  ticker: AUTO_EDIT_LIVE
    ? ["New: Clipiro Autopilot", "Your raw take, edited for you", "Finished Reels and YouTube videos in minutes"]
    : ["Coming soon: Clipiro Autopilot", "Your raw take, edited for you", "Cuts, captions, B-roll and music, done in minutes"],
  cta: AUTO_EDIT_LIVE ? "Try Autopilot" : "Get early access",
  /** The closing banner on the product page. */
  banner: {
    eyebrow: AUTO_EDIT_LIVE ? "On every plan, Free included" : "Coming soon · Free plan included",
    title: "Film it once. Let Autopilot do the edit.",
    body: "Talk to the camera the way you normally would. Autopilot cuts the dead air, adds captions, B-roll and music, and hands back a finished Reel, ready to post.",
  },
} as const;
