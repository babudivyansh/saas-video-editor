// Homepage copy shared by the visible sections (Features.tsx, HowItWorks.tsx)
// and the Markdown version of the page (app/index.md/route.ts), so the two
// can't say different things. A plain module for the same reason as faqs.ts.
import { VOICE_COUNT_LABEL } from "./stats";

export const PILLAR_COPY = {
  clipping: {
    title: "AI Clipping & Shorts",
    description:
      "Turn podcasts, streams, and long uploads into ready-to-post vertical clips — AI finds the hooks, cuts the moments, and burns in captions.",
    bullets: ["Viral-moment detection", "Karaoke-style auto captions", "9:16, 1:1 & 16:9 exports"],
  },
  creation: {
    title: "AI Creation Tools",
    description:
      "Generate what you're missing: AI images, lifelike voiceovers, face swaps, background removal, and more — all in one place.",
    bullets: [`${VOICE_COUNT_LABEL} AI voices`, "AI image generation", "Image, audio & video enhancers"],
  },
  utilities: {
    title: "Free Utilities",
    description:
      "Everyday video chores, free and instant: compress videos, convert to MP3, balance audio, and download from YouTube or Instagram.",
    bullets: ["No credits required", "No watermarks", "Works right in your browser"],
  },
};

export const HOW_IT_WORKS_STEPS = [
  { title: "Upload your video", desc: "Drop in a YouTube link, podcast, webinar, or any long-form video." },
  { title: "AI finds viral moments", desc: "Clipiro scans for the most engaging, high-retention segments." },
  { title: "Customize captions", desc: "Fine-tune animated captions, hooks, framing, and brand styles." },
  { title: "Export & publish", desc: "Download platform-ready shorts and post them everywhere." },
];
