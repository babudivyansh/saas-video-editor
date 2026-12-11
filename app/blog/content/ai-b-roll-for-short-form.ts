import type { BlogPost } from "../types";
import { AUTHORS } from "../authors";
import { FREE_TIER_MONTHLY_BONUS_CREDITS, PLAN_NAME } from "@/lib/plans/tiers";
import { BROLL_CREDITS, BROLL_MAX_SEC, BROLL_MIN_SEC, REFRAME_CREDITS } from "@/lib/editor/ai-video-pricing";
import { SAMPLE_VIDEOS } from "@/lib/sample-projects";

// Alibaba's HappyWan (45-second single-pass video, released on fal; TNW 7 Dec,
// TechNode 8 Dec 2026) plus Instagram/Facebook's new rule that unlabelled
// realistic AI content loses recommendations (TechCrunch, 2 Dec 2026), tied to
// the editor's "Generate B-roll" tool.
//
// Clipiro facts are from the code: app/api/editor/ai/broll/route.ts +
// app/dashboard/editor/components/panels/BrollSection.tsx (captions over the
// marked range / selected caption / caption at the playhead, or a typed shot;
// a generated still with a slow camera move on an overlay lane, one undo step,
// failures refunded), lib/editor/ai-video-pricing.ts (credits and lengths,
// imported), AiToolsPanel.tsx VideoTab (Remove silences free, Smart reframe,
// Auto-enhance colour free, Upscale + Remove background on Pro and Agency per
// app/api/editor/ai/upscale|remove-background allowedTiers) and
// lib/autoclip-ai/config-shared.ts (AutoClip's generated-still B-roll, on for
// every plan by default, up to 3 per clip; admin-configurable, so worded
// loosely).
//
// Screenshots: the real editor on clipiro.com with a clip cut from the CC BY
// sample vlog, a typed B-roll shot and the AI video tools. The generated result
// itself was not captured (the test account's storage was full).

const dir = "/blog/ai-b-roll-for-short-form";
const vlog = SAMPLE_VIDEOS.find((v) => v.id === "vlog")!;
const vlogCredit = {
  name: `Project uses a clip from "${vlog.title}" by ${vlog.creator}, CC BY`,
  url: vlog.sourceUrl,
};
const proPlans = `${PLAN_NAME.pro} and ${PLAN_NAME.studio}`;

export const aiBRollForShortForm: BlogPost = {
  slug: "ai-b-roll-for-short-form",
  category: "Tutorial",
  title: "AI video can now run 45 seconds. Here's the AI footage your clips actually need",
  seoTitle: "AI B-roll for Shorts and Reels: a practical guide",
  metaDescription:
    "Alibaba's HappyWan makes 45-second AI videos, and Instagram now limits unlabelled AI posts. How to use AI B-roll in short clips without losing reach.",
  publishedAt: "2026-12-11",
  updatedAt: "2026-12-11",
  author: AUTHORS.founder,
  hero: {
    src: `${dir}/hero.webp`,
    alt: "Clipiro's editor with a vertical travel vlog clip on the timeline and the AI tools Video tab open: Remove silences, Generate captions, and Generate B-roll with the shot description \"an Indian passenger train pulling into a busy platform\" and an Add 3.0 s of B-roll button priced at 1 credit.",
    width: 1568,
    height: 686,
    credit: vlogCredit,
  },
  intro:
    "This week an AI video model learned to make 45 seconds of footage in one go, and Instagram started hiding unlabelled realistic AI posts from new audiences. Most creators don't need a 45-second AI film. They need the three seconds of footage that covers a jump cut, shows the thing they're talking about, and keeps people watching. Here's how to get that without it costing you reach.",
  body: [
    {
      heading: "What's happening",
      text: "Alibaba's new video model, HappyWan, can generate up to 45 seconds of video with sound in a single pass, according to The Next Web. Its previous model, Wan 3.0, topped out at 30 seconds. HappyWan launched on the fal platform on 7 December, and TechNode reported Alibaba's own details a day later.",
    },
    {
      lead: "What's new in it.",
      text: "TechNode says the model can change shot size and camera angle within one generation while keeping characters and scenes consistent, takes up to 70 references (images, video and audio), and lets you edit one section by timestamp without regenerating the whole clip. Alibaba itself says there's room to improve consistency between shots, and no outside test has confirmed the 45-second claim yet, The Next Web notes.",
    },
    {
      lead: "Meanwhile, the platforms want a label.",
      text: "On 2 December, Instagram said realistic AI content that could pass for a real photo or video now needs an AI disclosure, TechCrunch reported. Unlabelled posts become ineligible for recommendations to new audiences, and profiles that keep doing it lose recommendations altogether. The label itself doesn't affect distribution, Instagram says, and cartoons, digital art and minor AI edits are exempt. Facebook is making a similar change for Pages that post AI-generated people.",
    },
    {
      heading: "Why it matters for creators",
      text: "Longer AI scenes are great for ads and short films. For a creator talking to camera, the job is different: you already have the main footage, which is you. What makes a short clip feel edited is the cutaway, a two-to-four-second shot of the train, the dish, the product or the street you're describing, laid over your voice. It hides jump cuts, gives the eye something new every few seconds and shows what you're saying instead of just telling it.",
    },
    {
      lead: "Getting B-roll used to be the slow part.",
      text: "You either filmed it, which most people forget to do, or dug through stock sites for something close enough. Generating it from the sentence you're saying cuts that to a few seconds, which is why AI B-roll is more useful to most creators than a full AI scene.",
    },
    {
      lead: "The label rule changes how you post it.",
      text: "A realistic AI cutaway in a real video is exactly the kind of thing Instagram's new rule is about. Labelling costs you nothing, by Instagram's own account. Skipping the label can cost you the For You-style reach that short clips live on.",
    },
    {
      type: "table",
      caption: "AI footage in a short clip, and whether Instagram's new rule asks you to label it (rule announced 2 Dec 2026)",
      columns: ["Kind of AI footage", "Good for", "Label on Instagram?"],
      rows: [
        ["Full AI-generated scene (people, places)", "Ads, skits, storytelling", "Yes, if it looks real"],
        ["Realistic AI B-roll cutaway in your video", "Showing what you're talking about", "Yes, to be safe: it can pass for real footage"],
        ["Stylised AI graphics, cartoons, digital art", "Explainers, memes, motion graphics", "No, clearly stylised content is exempt"],
        ["Minor AI edits (colour, upscale, cleanup)", "Polishing your own footage", "No, minor AI edits are exempt"],
      ],
      sources: [
        { label: "TechCrunch, 2 Dec 2026", href: "https://techcrunch.com/2026/12/02/instagram-cracks-down-on-undisclosed-realistic-ai-generated-content/" },
        { label: "The Next Web, 7 Dec 2026", href: "https://thenextweb.com/news/alibaba-happywan-wan-4-45-second-ai-video-fal" },
        { label: "TechNode, 8 Dec 2026", href: "https://technode.com/2026/12/08/alibaba-unveils-happywan-ai-video-model-with-up-to-45-seconds-of-video-generation-in-a-single-run/" },
      ],
    },
    {
      heading: "How to add AI B-roll in Clipiro's editor",
      text: "Clipiro's editor can draw a cutaway for whatever you're saying and drop it over your speech. Here's the routine, using a clip from a travel vlog.",
    },
    {
      lead: "1. Open your clip in the editor.",
      text: "Add a video from an upload, your Assets or a clip AutoClip made, then open the AI tab on the left and switch to Video. If your video has captions, B-roll can work from what you're saying; if not, you'll describe the shot yourself.",
    },
    {
      lead: "2. Pick the moment.",
      text: "Generate B-roll uses, in order: a range you've marked with I and O, the caption you've selected, or the caption under the playhead. It shows you the line it's working from. Add a short description if you want a particular shot, such as \"an Indian passenger train pulling into a busy platform\".",
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-1-generate-b-roll.webp`,
        alt: "The editor's AI tools Video tab: Remove silences marked free, Generate captions at 1 minute per minute, and the Generate B-roll card priced at 1 credit with a typed shot description, an Add 3.0 s of B-roll button and a note that it makes a generated still with a slow camera move on an overlay lane, up to 5 seconds. The player shows a train station from the vlog.",
        width: 940,
        height: 510,
        caption: "Step 2: describe the shot, or let it work from your captions.",
        credit: vlogCredit,
      },
    },
    {
      lead: "3. Add it.",
      text: `Press Add. Clipiro generates a still image for the shot and gives it a slow camera move, between ${BROLL_MIN_SEC} and ${BROLL_MAX_SEC} seconds long, then lays it on an overlay lane over that stretch of speech. It costs ${BROLL_CREDITS} credit, Ctrl+Z removes it in one step, and if the shot can't be made your credit is refunded. Since it's a normal overlay clip, you can trim it, move it or swap it like any other.`,
    },
    {
      lead: "4. Finish the clip.",
      text: `The same tab has the rest of the clean-up. Remove silences and Auto-enhance colour are free. Smart reframe (${REFRAME_CREDITS} credit) finds the speaker and keeps them in a vertical frame. Upscale and Remove background are on the ${proPlans} plans.`,
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-3-ai-video-tools.webp`,
        alt: "The AI video tools for the selected clip: Smart reframe at 1 credit with a Follow the speaker (9:16) button, Auto-enhance colour marked free, Upscale marked Pro with 1440p and 4K options, and Remove background marked Pro with A person and Anything else options.",
        width: 940,
        height: 510,
        caption: "Step 4: reframe, colour and clean-up tools for the same clip.",
        credit: vlogCredit,
      },
    },
    {
      lead: "5. Label it when you post.",
      text: "If your cutaway looks like real footage, switch on the AI label when you post it to Instagram or Facebook. It's one tap, and under the new rule it's what keeps the clip eligible for recommendations.",
    },
    {
      type: "callout",
      tone: "tip",
      title: "One idea, one cutaway",
      text: "Keep each B-roll shot to two or three seconds and tie it to a noun you actually say: the train, the dish, the app. Cutaways that illustrate the line land; random pretty shots feel like filler.",
    },
    {
      type: "callout",
      tone: "note",
      title: "AutoClip can do this for you",
      text: "If you're cutting clips from a long video, AutoClip can add generated B-roll at the right moments as it makes each clip. Open the clip in the editor afterwards to swap or remove any shot.",
    },
    {
      type: "cta",
      heading: "Add B-roll to your next clip",
      body: "Open the editor, drop in a video and try Generate B-roll from the AI tab.",
      label: "Start free",
      href: "/register",
    },
  ],
  faqs: [
    {
      question: "What is B-roll in short-form video?",
      answer:
        "B-roll is the extra footage you cut to while you keep talking: a shot of the place, product or thing you're describing. In Shorts and Reels it covers jump cuts and gives viewers something new to look at every few seconds.",
    },
    {
      question: "Do I need to label AI B-roll on Instagram?",
      answer:
        "If it's realistic enough to pass for real footage, yes. Since 2 December 2026, Instagram makes unlabelled realistic AI content ineligible for recommendations to new audiences, according to TechCrunch, while the label itself doesn't affect distribution. Cartoons, digital art and minor AI edits are exempt.",
    },
    {
      question: "How long can AI-generated video be now?",
      answer:
        "Alibaba's HappyWan, released on fal in December 2026, can make up to 45 seconds of video with sound in one pass, up from 30 seconds for its earlier Wan 3.0 model. No outside test had confirmed that claim at launch.",
    },
    {
      question: "How do I add AI B-roll to a video for free?",
      answer:
        `In Clipiro's editor, open the AI tab, switch to Video and use Generate B-roll. Each shot costs ${BROLL_CREDITS} AI credit, and the free plan includes ${FREE_TIER_MONTHLY_BONUS_CREDITS} credits a month. The shot lands on an overlay lane over your speech, and a failed shot is refunded.`,
    },
  ],
  closing:
    "AI video is getting longer every month, but the shot that does the most work in a short clip is still the three-second cutaway. Generate it from what you're saying, keep it tight, and switch on the label when it looks real.",
};
