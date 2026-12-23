import type { BlogPost } from "../types";
import { AUTHORS } from "../authors";
import { AUTOPILOT } from "@/lib/campaigns/autopilot";
import { AUTO_EDIT_TEMPLATES, MAX_OWN_BROLL } from "@/lib/auto-edit/templates";

// Launch-sensitive lines read the same switch as every other Autopilot surface,
// so the post turns from "coming soon" into "available now" when #538 lands.
const LIVE = AUTOPILOT.live;

// ElevenLabs adding a video timeline and an agent that assembles the edit to
// its Flows canvas (ElevenLabs blog, 7 Dec 2026), alongside Instagram's First
// Draft (TechCrunch, 25 Aug) and YouTube's Gemini editing assistant for Shorts
// (announced 23 Sep, TechCrunch: early 2027), tied to Clipiro Autopilot.
//
// Written before launch; the lines below that read LIVE follow AUTO_EDIT_LIVE
// (lib/auto-edit/launch.ts, flipped by PR #538). Clipiro facts are from the
// code: lib/auto-edit/billing.ts (3 min / 1 min on Free, 5 credits + Clip
// Minutes for the source length, 2-credit tweaks, 3 Free edits a month, full
// refund on failure) — server-only, so worded here, not imported (same as
// app/tools/content.ts) — lib/auto-edit/templates.ts (the styles, own B-roll
// cap), lib/campaigns/autopilot.ts (status, product page) and
// app/dashboard/auto-edit/AutoEditFlow.tsx (pick a video → "Here's the plan"
// → "Your video is ready", Open in editor, plain-words changes).

const dir = "/blog/clipiro-autopilot";
const styleCount = AUTO_EDIT_TEMPLATES.length;
const styleNames = AUTO_EDIT_TEMPLATES.slice(0, 5)
  .map((t) => t.label)
  .join(", ");

export const clipiroAutopilot: BlogPost = {
  slug: "clipiro-autopilot",
  category: "Product",
  title: "AI editors now cut the whole video. Meet Clipiro Autopilot",
  seoTitle: "Clipiro Autopilot: AI that edits your raw take",
  metaDescription:
    `ElevenLabs, Instagram and YouTube are all building AI that assembles the edit. Here's what that means for creators, and how Clipiro Autopilot ${LIVE ? "does" : "will do"} it.`,
  publishedAt: "2026-12-09",
  updatedAt: "2026-12-09",
  author: AUTHORS.founder,
  hero: {
    src: `${dir}/hero.webp`,
    alt: "Clipiro Autopilot's \"Here's the plan\" screen: a list of what the AI will do, each with an on/off switch (remove pauses, hook first, captions, zooms, AI B-roll, motion graphics, sound effects, music and colour grade), a Bold Talker style picked with a \"Let AI choose\" option, and an Edit it button priced at 1 Clip Minute plus 5 credits for a 7-second video.",
    width: 1425,
    height: 580,
    caption: "Autopilot shows its plan, and what it costs, before it edits anything.",
  },
  intro:
    "This week ElevenLabs gave its AI agent a video timeline: describe the video, and it lays out the cut. Instagram and YouTube are heading the same way. For anyone who films themselves talking, that's the part of the job worth handing over, because the editing, not the filming, is what stops most creators posting more often.",
  body: [
    {
      heading: "What's happening",
      text: "On 7 December, ElevenLabs published a December update to Flows, its canvas for chaining AI image, video and voice tools. Its video editor from Studio now runs inside Flows as a node: you connect video, image, audio and text to it, and they land on a multi-track timeline you can trim, layer and export without leaving the canvas.",
    },
    {
      lead: "The agent builds the cut.",
      text: "The bigger change is the Flows Agent. ElevenLabs says you can describe the video you want and the agent builds and edits the timeline in one pass, going from generated shots to a finished cut without placing clips by hand. The same update added a Voice Design node that makes a voice from a text prompt or a character image.",
    },
    {
      lead: "The platforms are doing it too.",
      text: "In August, Instagram started rolling out First Draft for Reels on iPhone, which trims the clips you pick and removes pauses to give you a rough first cut, according to TechCrunch. In September, YouTube announced a Gemini-powered editing assistant for Shorts and the YouTube Create app that you talk to in plain language; TechCrunch reported it's due in early 2027.",
    },
    {
      type: "table",
      caption: "AI tools that assemble an edit for you, as announced (December 2026)",
      columns: ["Tool", "What it does", "Status"],
      rows: [
        ["ElevenLabs Flows Agent", "Builds and edits a multi-track timeline from a description, mostly of AI-generated shots", "Announced 7 Dec 2026"],
        ["Instagram First Draft", "Trims the clips you select and removes pauses for a rough first cut", "Rolling out on iPhone since Aug 2026"],
        ["YouTube editing assistant", "Edits Shorts from plain-language requests, with the manual timeline still available", "Announced Sep 2026; due early 2027"],
        [
          "Clipiro Autopilot",
          `Cuts one raw take into a finished Reel, Short or YouTube video with captions, zooms, B-roll, music and colour, in ${styleCount} styles`,
          LIVE ? "Available now on every plan" : "Coming soon",
        ],
      ],
      sources: [
        { label: "ElevenLabs, What's new in Flows, 7 Dec 2026", href: "https://elevenlabs.io/blog/whats-new-in-flows" },
        { label: "TechCrunch, Instagram's First Draft, 25 Aug 2026", href: "https://techcrunch.com/2026/08/25/instagrams-first-draft-feature-aims-to-make-editing-reels-less-tedious/" },
        { label: "TechCrunch, YouTube's new AI features, 23 Sep 2026", href: "https://techcrunch.com/2026/09/23/youtube-releases-new-ai-features-for-creators-within-its-studio-app/" },
      ],
    },
    {
      heading: "Why it matters for creators",
      text: "A one-minute talking video can easily take an hour to edit. You scrub for the false starts, cut every \"um\", decide which line should open the video, time the captions, find B-roll for the thing you mentioned, pick music that doesn't fight your voice, and fix the colour. None of it is hard. All of it is slow, and it's the reason a good idea filmed on Monday is still sitting on your phone on Friday.",
    },
    {
      lead: "Generated video isn't your problem.",
      text: "Most AI agents so far are built around generating new footage. Most creators already have the footage: one take of themselves, talking to the camera. What they need is an editor that works on that take and keeps them in it, not one that replaces them with stock shots.",
    },
    {
      lead: "You still need to see the plan.",
      text: "An edit you can't inspect is an edit you can't trust. The useful version tells you what it will cut and add before it spends anything, and hands you a timeline you can change afterwards, not a flat video file.",
    },
    {
      heading: LIVE ? "How Clipiro Autopilot does it" : "How Clipiro Autopilot will do it",
      text: `Autopilot is Clipiro's new AI editor for exactly that job: one raw take in, a finished video out. ${LIVE ? "It's available now on every plan" : "It's coming soon to every plan"}, including the free one. Here's how it works.`,
    },
    {
      lead: "1. Drop your take.",
      text: `Upload a video of up to 3 minutes (1 minute on the free plan), or pick one you've already uploaded. If you have your own extra shots, add up to ${MAX_OWN_BROLL} clips or photos and Autopilot cuts to them where they fit before it generates any AI B-roll.`,
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-1-drop.webp`,
        alt: "Autopilot's first screen, \"Turn your raw take into a finished Reel\": a drop zone that says one video, up to 3 minutes, with Upload video and From Assets buttons and the jobs it does listed underneath: pauses cut, hook first, captions, B-roll and music.",
        width: 1175,
        height: 510,
        caption: "Step 1: upload a take or pick one from your Assets.",
      },
    },
    {
      lead: "2. Pick a style, or let the AI choose.",
      text: `There are ${styleCount} styles, including ${styleNames}. Each has its own pace, captions, motion graphics, sound effects, music and colour grade. Choose one, or pick "Let AI choose" and Autopilot decides after it has listened to your video. You can make a 9:16 Reel, Short or TikTok, or a 16:9 YouTube video.`,
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-2-styles.webp`,
        alt: "The Pick a style gallery with 15 styles, each previewed with its own caption look: Bold Talker, Clean Minimal, Story Time, Listicle / Top 5, Product Showcase, Raw Single Take, Podcast Clip, Tutorial / How-to, Cinematic Vlog, News / Explainer, Hype / Motivation, Before / After, Meme Edit, Aesthetic / Soft and Faceless Voiceover, plus Let AI choose.",
        width: 1568,
        height: 455,
        caption: "Step 2: every style has its own captions, pace, music and grade.",
      },
    },
    {
      lead: "3. Approve the plan.",
      text: "Before anything is spent, Autopilot shows you its plan: what it will cut, where it zooms, which captions and B-roll it adds, the music and the colour. It removes silences, filler words and flubbed retakes, and opens on your strongest line. Captions follow every cut, so they stay in sync. Every step has a switch, so you can turn off anything you don't want, like the music or the zooms.",
    },
    {
      lead: "Fine-tune if you want to.",
      text: "Under Fine-tune you can set the pace (calm, balanced or fast), switch between a short 9:16 and a long 16:9 video, add your own B-roll, ask for 4K on Pro and Agency plans, and tell the AI anything in plain words, like \"it's for a skincare brand, keep it calm\".",
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-3-fine-tune.webp`,
        alt: "Autopilot's Fine-tune panel: pace set to Balanced (with Calm and Fast), format set to Short 9:16 with Long 16:9 as the other option, AI video shots, Your own B-roll with an Add clips button, Export in 4K and Fix a slip in my voice switches, and a Tell the AI anything text box.",
        width: 895,
        height: 455,
        caption: "Step 3: Fine-tune. Included AI video shots depend on your plan.",
      },
    },
    {
      lead: "4. Post it, or change it.",
      text: "When it's done you can download it, ask for changes in plain words (\"more zooms\", \"cut the part about pricing\"), or open it in Clipiro's editor. Autopilot builds a normal editor timeline, so every cut, caption, zoom and B-roll shot is a clip you can move or delete by hand. On paid plans it can go straight to Social Tracker, where YouTube posts itself and Instagram and Facebook get a ready-to-post reminder.",
    },
    {
      type: "callout",
      tone: "note",
      title: LIVE ? "What it costs" : "What it will cost",
      text: "Each edit uses Clip Minutes for the length of your take plus 5 AI credits. Trying another change on the same take costs 2 credits, and an edit that fails is refunded in full. The free plan includes 3 Autopilot edits a month, watermarked at 720p.",
    },
    {
      type: "callout",
      tone: "tip",
      title: "Film for the edit",
      text: "Say your best line twice if you fluff it: Autopilot keeps the clean take and cuts the slip. Name things out loud (\"this is the new lens\") so it knows where B-roll belongs.",
    },
    {
      heading: "Autopilot or AutoClip?",
      text: "They solve opposite problems. Autopilot is for a short raw take of you talking, up to 3 minutes, and turns it into one finished video. AutoClip is for long videos, like podcasts, streams and webinars, and finds the best moments to turn into several short clips. If your source is longer than 3 minutes, start with AutoClip.",
    },
    {
      type: "cta",
      heading: LIVE ? "Edit your next take with Autopilot" : "See Autopilot before it opens",
      body: LIVE
        ? "Drop in one raw take, approve the plan, and get back a finished video. The free plan includes 3 edits a month."
        : "Watch the styles and see what a finished edit looks like. Clipiro accounts get an email the day it opens.",
      label: LIVE ? AUTOPILOT.cta : "Take a look",
      href: LIVE ? AUTOPILOT.href : AUTOPILOT.page,
    },
  ],
  faqs: [
    {
      question: "Can AI edit a video for me automatically?",
      answer:
        `Yes, and it's getting common. ElevenLabs' Flows Agent can build a timeline from a description, Instagram's First Draft trims clips and removes pauses for Reels, and YouTube has announced a conversational editing assistant for Shorts. Clipiro Autopilot${LIVE ? "" : ", coming soon,"} turns one raw take into a finished video with cuts, captions, B-roll, music and colour.`,
    },
    {
      question: "When is Clipiro Autopilot available?",
      answer: LIVE
        ? "It's available now on every Clipiro plan, including the free one. Open Autopilot from your dashboard, or see the styles and how it works on the Autopilot page first."
        : "It's coming soon, on every plan including the free one. Clipiro accounts will get an email the day it opens, and you can see the styles and how it works on the Autopilot page now.",
    },
    {
      question: "How long can a video be for Autopilot?",
      answer:
        "Up to 3 minutes on paid plans and 1 minute on the free plan. It's made for one take of you talking. For long videos such as podcasts and streams, use AutoClip to cut them into clips.",
    },
    {
      question: "Can I edit the video after Autopilot is done?",
      answer:
        "Yes. Ask for changes in plain words, or open it in Clipiro's editor, where every cut, caption, zoom and B-roll shot is a normal clip on the timeline that you can move or delete.",
    },
  ],
  closing:
    "AI that assembles the whole edit is arriving everywhere this year. The version worth using works on the footage you already have, shows you its plan, and leaves you a timeline you can still change. That's what Autopilot is built to do.",
};
