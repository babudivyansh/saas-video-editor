import type { BlogPost } from "../types";
import { AUTHORS } from "../authors";
import { PLAN_NAME } from "@/lib/plans/tiers";
import { MAX_COPILOT_STEPS } from "@/lib/editor/copilot";
import { EXPORT_4K_MAX_SECONDS, EXPORT_4K_MIN_TIER } from "@/lib/editor/export-quality";
import { SAMPLE_VIDEOS } from "@/lib/sample-projects";

// CapCut's ChatGPT plug-in going live in the US on 30 Nov 2026 (SCMP, 1 Dec;
// Dataconomy, 1 Dec), tied to the Clipiro editor's own "type what you want"
// copilot. Every CapCut fact rests on those two reports and is attributed.
//
// Clipiro facts are from the code: lib/editor/copilot.ts (the fixed action
// list, MAX_COPILOT_STEPS, nothing the model says runs as code),
// app/dashboard/editor/components/CommandPalette.tsx (plan shown, applied as
// one undo step), app/api/editor/ai/copilot/route.ts + lib/fair-use.ts (free
// under the editor's daily AI allowance; fair-use.ts and render-pricing.ts are
// server-only, so their numbers are worded, not imported), AiToolsPanel.tsx + SilenceDialog.tsx
// (the AI tools and Remove silences), lib/render-pricing.ts and
// lib/editor/export-quality.ts + render-job.ts (export prices, 4K, free-plan
// watermark and 720p cap).
//
// Screenshots: the real editor on clipiro.com with the CC BY sample vlog, a
// typed request and its plan, and the Remove silences dialog. Nothing exported.

const dir = "/blog/ai-video-editing-by-chat";
const vlog = SAMPLE_VIDEOS.find((v) => v.id === "vlog")!;
const vlogCredit = {
  name: `Project uses "${vlog.title}" by ${vlog.creator}, CC BY`,
  url: vlog.sourceUrl,
};
const fourKPlan = PLAN_NAME[EXPORT_4K_MIN_TIER];
const fourKMinutes = EXPORT_4K_MAX_SECONDS / 60;

export const aiVideoEditingByChat: BlogPost = {
  slug: "ai-video-editing-by-chat",
  category: "Tutorial",
  title: "CapCut now edits videos inside ChatGPT. Here's what editing by chat is good for",
  seoTitle: "AI video editing by chat, explained",
  metaDescription:
    "CapCut's ChatGPT plug-in lets you edit video by typing. What it does, where chat editing helps, where a timeline still wins, and how to try it in Clipiro.",
  publishedAt: "2026-12-02",
  updatedAt: "2026-12-02",
  author: AUTHORS.founder,
  hero: {
    src: `${dir}/hero.webp`,
    alt: "Clipiro's editor command bar with the request \"make it warm and cinematic, fade in and out, and add the title First day in India at the start\" and the AI's four-step plan: Cinematic filter on every clip, warmer colour, a one-second fade in and out, and the title, with Apply and Cancel buttons and a note that Ctrl+Z undoes all of it.",
    width: 910,
    height: 400,
    credit: vlogCredit,
  },
  intro:
    "This week CapCut arrived inside ChatGPT: describe the video you want, and it drafts the edit. It's the clearest sign yet that \"tell the editor what you want\" is becoming normal. For creators, the question isn't whether that's impressive. It's which parts of an edit you can actually hand to a sentence, and which still need your hands on a timeline.",
  body: [
    {
      heading: "What CapCut launched",
      text: "ByteDance's CapCut plug-in went live inside ChatGPT on 30 November, according to the South China Morning Post. It follows a preview in October and is aimed at businesses and creators making product ads and social content. Kuaishou's Kling AI had launched its own video plug-in for ChatGPT the week before.",
    },
    {
      lead: "How it works.",
      text: "According to Dataconomy, US users start in ChatGPT by typing a prompt or uploading clips. ChatGPT produces an editing plan and a draft video, which you can revise with more plain-language requests, then export to CapCut for detailed manual editing. Early access was mainly through the ChatGPT desktop app for Mac and Windows.",
    },
    {
      lead: "What else CapCut announced.",
      text: "At the same October event, CapCut also talked about new generative tools, an upcoming AI agent for CapCut itself, and support for C2PA credentials that label AI-generated material, Dataconomy reports.",
    },
    {
      type: "table",
      caption: "Which editing jobs suit a typed request, and which still need a timeline",
      columns: ["Job", "Good for chat?", "Why"],
      rows: [
        ["Apply a look to the whole video", "Yes", "One instruction, many clips: filter, colour, speed"],
        ["Change the format (9:16, 1:1, 16:9)", "Yes", "A single setting you can name"],
        ["Fades, transitions, a title card", "Yes", "Clear, repeatable steps"],
        ["Cut pauses and filler words", "Partly", "Easy to ask for, but you should hear the result"],
        ["Pick the best moment from an hour", "Not really", "Needs the whole video watched and judged"],
        ["Time a joke or a beat drop", "No", "Frame-level timing is faster by eye and ear"],
      ],
      sources: [
        { label: "South China Morning Post, 1 Dec 2026", href: "https://www.scmp.com/tech/article/3376451/bytedances-capcut-lands-chatgpt-chinese-ai-firms-press-advantage-video" },
        { label: "Dataconomy, 1 Dec 2026", href: "https://dataconomy.com/2026/12/01/capcut-launches-chatgpt-plugin-for-ai-video-editing-in-the/" },
      ],
    },
    {
      heading: "Why it matters for creators",
      text: "Most of the clicks in a short-form edit aren't creative. They're applying the same filter to twelve clips, nudging every fade to the same length, or switching a horizontal project to 9:16. Those are exactly the jobs a typed request does well, because they're easy to describe and boring to do.",
    },
    {
      lead: "The risk is losing the plan.",
      text: "A chat tool that edits first and explains later can leave you guessing what changed. The useful version shows you its plan before it touches anything, and lets you undo the lot in one go.",
    },
    {
      lead: "Taste still lives on the timeline.",
      text: "No prompt knows that the punchline lands half a second earlier than the transcript says. Chat editing is best at the setup and the clean-up; the cuts that make a clip feel good are still yours.",
    },
    {
      heading: "How to edit by typing in Clipiro's editor",
      text: "Clipiro's editor has a command bar that does this inside the timeline you're already working in. Here's the routine, using a sample travel vlog.",
    },
    {
      lead: "1. Open your project and press Ctrl+K.",
      text: "Add your video to the editor, from an upload, your Assets or a clip AutoClip made, then press Ctrl+K (Cmd+K on a Mac) or click the search bar at the top. It finds any editor action by name, and anything it doesn't recognise becomes a question for the AI.",
    },
    {
      lead: "2. Say what you want, then read the plan.",
      text: `Type a request like "make it warm and cinematic, fade in and out, and add a title". The AI answers with a plan of up to ${MAX_COPILOT_STEPS} steps, chosen only from a fixed list of editor actions: a filter or colour change on every clip, transitions, speed, fades, a title, the aspect ratio, frame rate, background colour and audio levelling. Nothing happens until you press Apply, and Ctrl+Z undoes the whole plan in one step. Requests are free, within the editor's daily AI allowance, which is larger on paid plans.`,
    },
    {
      lead: "3. Hand the fiddly clean-up to the AI tools.",
      text: "Some jobs need you to check the result, so the copilot opens the right panel instead of guessing. Remove silences finds every pause longer than the length you pick (half a second, 0.8 seconds or 1.2 seconds), cuts them out and shifts captions and overlays to stay in sync. It's free. The AI tools tab can also rewrite or shorten a caption, strip filler words, and translate every caption while keeping its timing.",
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-3-remove-silences.webp`,
        alt: "The editor's Remove silences dialog: it finds quiet gaps in the video clips and cuts them out while keeping captions and overlays in sync, with a choice of cutting pauses longer than 0.5, 0.8 or 1.2 seconds, a Find pauses button, and a note that it's free and Ctrl+Z undoes the cut.",
        width: 730,
        height: 325,
        caption: "Step 3: Remove silences shows its settings before it cuts anything.",
      },
    },
    {
      lead: "4. Make the cuts that matter by hand, then export.",
      text: `Scrub through, tighten the moments that carry the clip, and export. On a paid plan, everyday exports are free within a generous daily allowance. On the free plan an export costs a credit and comes out at 720p with a small watermark. 4K export, for videos up to ${fourKMinutes} minutes, is available on ${fourKPlan} and up, and costs a few credits.`,
    },
    {
      type: "callout",
      tone: "tip",
      title: "Write requests like a brief, not a wish",
      text: "\"Make it better\" gives the AI nothing to act on. \"Warmer colour, 9:16, one-second fades, title 'Day 1' at the start\" gives it four steps it can do and you can check.",
    },
    {
      type: "callout",
      tone: "note",
      title: "Start with the right clips",
      text: "Chat editing polishes a clip; it doesn't find one. If you're starting from a long video, let AutoClip pick the moments first, then open the best one in the editor to finish it.",
    },
    {
      type: "cta",
      heading: "Try editing by typing",
      body: "Open the editor, drop in a video and press Ctrl+K.",
      label: "Start free",
      href: "/register",
    },
  ],
  faqs: [
    {
      question: "Can ChatGPT edit videos now?",
      answer:
        "Through plug-ins, yes. CapCut's plug-in went live in ChatGPT on 30 November 2026, and Kling AI launched a video plug-in the week before, according to the South China Morning Post. With CapCut's, you describe the video or upload clips, get a draft, revise it in chat, then open it in CapCut to finish.",
    },
    {
      question: "Is the CapCut ChatGPT plug-in available outside the US?",
      answer:
        "Reports so far describe it as a US launch, with early access mainly through the ChatGPT desktop app for Mac and Windows. CapCut hadn't publicly confirmed a wider web and mobile rollout, according to Dataconomy.",
    },
    {
      question: "What can you ask an AI video editor to do?",
      answer:
        "Things you can describe in a sentence work best: a look or colour change across the whole video, the aspect ratio, fades and transitions, playback speed, a title card, removing pauses. Picking the best moments from a long video and timing cuts to the beat are still better done with a tool built for it, or by hand.",
    },
    {
      question: "Does Clipiro have an AI editing assistant?",
      answer:
        "Yes. In Clipiro's editor, press Ctrl+K and type what you want. The AI proposes a plan from a fixed set of editor actions, shows it to you, and applies it only when you press Apply. Ctrl+Z undoes the whole plan.",
    },
  ],
  closing:
    "Editing by chat is real now, and it's good at the parts of an edit nobody enjoys. Let it handle the setup and the clean-up, check its plan before you apply it, and keep the cuts that make your clip feel like yours.",
};
