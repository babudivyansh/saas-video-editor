import type { BlogPost } from "../types";
import { AUTHORS } from "../authors";
import { BONUS_CREDITS_EXPIRY_DAYS, FREE_TIER_MONTHLY_BONUS_CREDITS } from "@/lib/plans/tiers";
import { IMAGE_GENERATOR_STARTING_CREDIT_COST } from "@/lib/tool-costs";
import { DEFAULT_IMAGE_MODEL_ID, getImageModel } from "@/lib/models/imageModels";

// YouTube's 27 Nov 2026 Creator Insider update (custom Shorts thumbnails from
// the YouTube Studio mobile app, Ask Studio help with thumbnails, the 9:16
// image with a 2:3 "sweet spot", no A/B tests on Shorts), as reported by
// PPC Land on 28 Nov. Every YouTube fact here rests on that article and is
// worded as "according to".
//
// Clipiro facts are from the code: app/components/ImageGeneratorTool.tsx (the
// shape defaults to 9:16, per-model ratios, the cost row, Enhance prompt,
// Download), lib/models/imageModels.ts (models, which plans can use each,
// which offer 2:3) and lib/tool-costs.ts (the cheapest model's price). No
// model takes an input image, so the post doesn't claim you can start from a
// frame of your video.
//
// Screenshots: the real tool on clipiro.com with a typed prompt, stopped
// before Generate; the account's balance line is blurred.

const dir = "/blog/youtube-shorts-thumbnails";
const defaultModel = getImageModel(DEFAULT_IMAGE_MODEL_ID);
const twoByThree = defaultModel.aspectRatios?.includes("2:3") ?? false;

export const youtubeShortsThumbnails: BlogPost = {
  slug: "youtube-shorts-thumbnails",
  category: "Tutorial",
  title: "You can now add Shorts thumbnails from your phone. Here's how to make one that survives the crop",
  seoTitle: "YouTube Shorts thumbnails from your phone",
  metaDescription:
    "YouTube now lets you add custom Shorts thumbnails in the Studio app. What changed, the 9:16 size and 2:3 safe area, and how to make one with AI in minutes.",
  publishedAt: "2026-11-30",
  updatedAt: "2026-11-30",
  author: AUTHORS.founder,
  hero: {
    src: `${dir}/hero.webp`,
    alt: "Clipiro's AI Image Generator with a prompt for a vertical Shorts thumbnail of a podcast host at a microphone, the Gemini 2.5 Flash Image model at 2 credits, and the shape menu open with 9:16 selected among eight aspect ratios including 2:3, next to an empty result panel.",
    width: 1388,
    height: 668,
  },
  intro:
    "If you post Shorts from your phone, adding a custom thumbnail used to mean finding a computer. As of last week, it doesn't. YouTube says you can now set a Short's cover image straight from the YouTube Studio app, and its AI assistant can help you come up with one. The catch is the same as ever: most people make the image, it gets cropped on the channel grid, and the headline is cut in half.",
  body: [
    {
      heading: "What YouTube changed",
      text: "On 27 November, YouTube's Creator Insider channel announced that custom Shorts thumbnails now work in the YouTube Studio mobile app, according to PPC Land's report the next day. Custom Shorts thumbnails had only been possible from a computer since they launched in July.",
    },
    {
      lead: "Three ways to set the cover.",
      text: "You can add your own image when you upload the Short, or later by tapping the pencil icon on it in Studio. If you don't have an image, Ask Studio, YouTube's built-in AI assistant, can brainstorm ideas, draft concepts or generate a finished image. Or you can pick a suggested frame from the Short itself.",
    },
    {
      lead: "The size, and the part that gets cut.",
      text: "The thumbnail should be 9:16, the same shape as the Short. But on grids and shelves, such as your channel's Shorts tab, YouTube can trim the top and bottom. Its advice is to keep the important parts of the image inside a 2:3 area. On a 9:16 image that's roughly the middle five-sixths of the height.",
    },
    {
      lead: "What hasn't changed.",
      text: "There's still no A/B testing for Shorts thumbnails. Testing up to three thumbnails against each other remains a long-form-only feature, so on Shorts you're choosing on judgement, not data.",
    },
    {
      type: "table",
      caption: "YouTube Shorts thumbnails as of 27 November 2026, as reported by PPC Land",
      columns: ["Question", "Answer"],
      rows: [
        ["Where can I add one?", "YouTube Studio on a computer, and now the YouTube Studio mobile app"],
        ["When?", "During upload, or later with the pencil icon"],
        ["What shape?", "9:16, the same as the Short"],
        ["What's safe from cropping?", "A 2:3 area; keep faces and words inside it"],
        ["Recommended size", "2160 × 3840 pixels, JPG or PNG (YouTube Help Center)"],
        ["Can I A/B test it?", "No, A/B tests are still long-form only"],
        ["Can AI help?", "Ask Studio can brainstorm, draft or generate thumbnail images"],
      ],
      sources: [
        { label: "PPC Land, 28 Nov 2026", href: "https://ppc.land/youtube-lets-creators-add-shorts-thumbnails-from-their-phones/" },
      ],
    },
    {
      heading: "Why it matters for creators",
      text: "Most Shorts views come from the swipe feed, where nobody sees a thumbnail. So it's fair to ask why this matters at all. The answer is everywhere else: your channel's Shorts tab, search results, and the shelves on the home page. That's where someone decides whether to watch more of you, and where a brand looks before offering a deal.",
    },
    {
      lead: "A grid of random frames looks unfinished.",
      text: "When YouTube picks a frame, you often get someone mid-blink or mid-word. Twenty of those in a row make a channel look careless, even when the videos are good.",
    },
    {
      lead: "No A/B tests means fewer second chances.",
      text: "On long videos you can let YouTube test three thumbnails and keep the winner. On Shorts you get one shot, so it's worth a minute to get the framing right instead of fixing it later.",
    },
    {
      heading: "How to make a Shorts thumbnail with Clipiro's AI Image Generator",
      text: "Ask Studio is one option. If you want to try a few models and keep every version in one place, Clipiro's AI Image Generator works the same way: describe the picture, pick a shape, generate, download. Here's the routine.",
    },
    {
      lead: "1. Describe the moment, not the video.",
      text: "Write what the thumbnail should show: who's in it, their expression, the setting, and the light. Ask for empty space where a headline will go, and say it's for a vertical thumbnail. If you only have a rough idea, press Enhance prompt and the tool turns it into a fuller description.",
    },
    {
      lead: "2. Pick the shape and the model.",
      text: `The shape is already set to 9:16, the right one for Shorts.${twoByThree ? " Some models also offer 2:3 if you'd rather make just the safe area." : ""} Then choose a model. Each one shows its price in credits before you generate, starting at ${IMAGE_GENERATOR_STARTING_CREDIT_COST} credits an image, and the default, ${defaultModel.displayName}, works on every plan, including free.`,
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-2-model.webp`,
        alt: "The AI Image Generator's model menu open under a thumbnail prompt: Gemini 2.5 Flash Image selected, with Seedream 5.0, GPT Image 2, Flux 2, Nano Banana 2, Ideogram 4 and Krea 2 listed, each with its credit price.",
        width: 1388,
        height: 668,
        caption: "Step 2: every model shows its price before you generate. The account balance is blurred.",
      },
    },
    {
      lead: "3. Generate, then check the crop.",
      text: "Generate an image and look at it as YouTube will: imagine roughly the top and bottom 8% of it gone. If a face or a word sits in those strips, regenerate or move it. Each image is kept in a recent-generations list, so you can compare a few before choosing.",
    },
    {
      lead: "4. Download it and add it in Studio.",
      text: "Download the image, then open the Short in the YouTube Studio app, tap the pencil icon and upload it as the thumbnail. If you add a headline, do it in the photo editor you already use, or ask for the exact words in your prompt and check the spelling before you post.",
    },
    {
      type: "callout",
      tone: "tip",
      title: "Keep it readable at grid size",
      text: "A Shorts thumbnail is small on a channel grid. One face, one emotion and three or four words beat a busy scene. Check your image at phone-grid size before uploading it.",
    },
    {
      type: "callout",
      tone: "note",
      title: "Use pictures of you, not someone else",
      text: "An AI image is a stand-in. If the Short features you, a thumbnail that looks like a different person can feel like a bait-and-switch. Use the generator for backgrounds, scenes and mood, and use a real photo or frame when the face matters.",
    },
    {
      type: "cta",
      heading: "Make your next Shorts thumbnail in a minute",
      body: `Free accounts get ${FREE_TIER_MONTHLY_BONUS_CREDITS} AI credits a month, valid for ${BONUS_CREDITS_EXPIRY_DAYS} days, enough to try a few thumbnails.`,
      label: "Try the AI Image Generator",
      href: "/register",
    },
  ],
  faqs: [
    {
      question: "Can you add a custom thumbnail to a YouTube Short on mobile?",
      answer:
        "Yes. YouTube announced on 27 November 2026 that you can upload a custom Shorts thumbnail in the YouTube Studio mobile app, either while uploading or later by tapping the pencil icon on the Short, according to PPC Land.",
    },
    {
      question: "What size should a YouTube Shorts thumbnail be?",
      answer:
        "Use a 9:16 image, the same shape as the Short. YouTube's Help Center gives 2160 × 3840 pixels as best practice, and YouTube advises keeping the important parts inside a 2:3 area so they aren't cropped on grids and shelves.",
    },
    {
      question: "Can you A/B test YouTube Shorts thumbnails?",
      answer:
        "Not yet. YouTube's thumbnail and title A/B tests only work on long-form videos. YouTube has said it will start testing different cuts of the same video on Shorts first, but that's a separate feature.",
    },
    {
      question: "Can AI make a YouTube Shorts thumbnail?",
      answer:
        "Yes. YouTube's Ask Studio can generate thumbnail images, and tools like Clipiro's AI Image Generator make 9:16 images from a text description with a choice of models. Treat the result as a starting point, and keep your real face in thumbnails for videos that feature you.",
    },
  ],
  closing:
    "Custom Shorts thumbnails on your phone removes the last reason to skip them. Make the image 9:16, keep what matters in the middle, and treat your Shorts tab like a storefront, because that's how viewers and brands read it.",
};
