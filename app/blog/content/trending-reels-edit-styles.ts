import type { BlogPost } from "../types";
import { AUTHORS } from "../authors";
import { AUTOPILOT } from "@/lib/campaigns/autopilot";
import { AUTO_EDIT_TEMPLATES, templateExtraCredits } from "@/lib/auto-edit/templates";
import { MONTAGE_CREDITS, MONTAGE_FORMATS, MONTAGE_MAX_SEC, findMontageFormat } from "@/lib/auto-edit/montage-formats";

// YouTube's test of conversational editing in YouTube Create ("Edit assist")
// and Shorts ("Help me edit"), posted by TeamYouTube on 9 Dec 2026 and
// reported by Social Media Today on 10 Dec, tied to Autopilot's trend styles.
// The 9 Dec post (clipiro-autopilot.ts) introduced Autopilot; this one is about
// choosing an edit STYLE, plus the Trend montage.
//
// Launch-sensitive lines read AUTOPILOT.live (lib/auto-edit/launch.ts), so the
// post is right whether it merges before or after the launch PR (#538).
//
// Clipiro facts are from the code: lib/auto-edit/templates.ts (the styles, what
// each does and suits, the extra credits) and lib/auto-edit/montage-formats.ts
// (the montage formats, clip limits, credits) are imported. lib/auto-edit/
// billing.ts is server-only, so its numbers are worded (3 min / 1 min on Free,
// 5 credits + Clip Minutes, 2-credit changes, 3 Free edits a month, refunds).
// start-montage.ts: a montage counts towards the Free plan's monthly edits.
//
// Screenshots: the real Autopilot on clipiro.com with a stock clip. Nothing was
// rendered or charged.

const LIVE = AUTOPILOT.live;
const dir = "/blog/trending-reels-edit-styles";
const styleCount = AUTO_EDIT_TEMPLATES.length;
const cutOutCredits = templateExtraCredits("behind-the-head");
const recap = findMontageFormat("year-recap")!;
const montageNames = MONTAGE_FORMATS.filter((f) => f.id !== recap.id)
  .map((f) => f.label)
  .join(", ");

export const trendingReelsEditStyles: BlogPost = {
  slug: "trending-reels-edit-styles",
  category: "Guide",
  title: `YouTube is testing an AI editor. Here are ${styleCount} Reels edit styles worth asking for`,
  seoTitle: `${styleCount} trending Reels edit styles, explained`,
  metaDescription:
    "YouTube is testing AI editing by chat, but you still have to know what to ask for. Ten popular Reels edit styles, who each one suits, and how to get them.",
  publishedAt: "2026-12-13",
  updatedAt: "2026-12-13",
  author: AUTHORS.founder,
  hero: {
    src: `${dir}/hero.webp`,
    alt: "Clipiro Autopilot's \"Here's the plan\" screen for a 7-second vertical clip: nine steps with on/off switches (remove pauses, hook first, captions, zooms, AI B-roll, motion graphics, sound effects, music and colour grade), the Premium Talker style picked under an \"All 10 styles\" link, and an Edit it button priced at 1 Clip Minute plus 5 credits.",
    width: 1425,
    height: 580,
    caption: "Autopilot's plan for a clip, with the style picked on the right.",
  },
  intro:
    "YouTube has started testing an editor you talk to. Ask it to sort your clips, add a title or find upbeat music, and it does. That takes care of the clicking. It doesn't answer the question most creators get stuck on: what should this video look like? \"Make it good\" isn't an instruction. \"Whip-pan between points with a zoom reset on each one\" is. So here are the edit styles you keep seeing on Reels, by name, and which one fits the video you just filmed.",
  body: [
    {
      heading: "What YouTube is testing",
      text: "On 9 December, YouTube's team said it's trying out conversational editing with a limited group of creators. In the YouTube Create app the option is called Edit assist, and in Shorts it's called Help me edit. You type what you want in English, and you can switch between the chat and the normal timeline whenever you like.",
    },
    {
      lead: "What it can and can't do.",
      text: "YouTube's examples are organising your uploaded clips, adding a title and picking upbeat music. It works on footage you already have and can't generate new visuals, Social Media Today reports, and YouTube warns that it's early, so edits may be slow. The test covers selected creators in 14 countries, including India, the US, Brazil and Indonesia.",
    },
    {
      lead: "The detail worth noticing.",
      text: "YouTube is also testing a feed of Shorts you can use as templates inside YouTube Create, according to the same report. In other words, it's working on both halves of the problem: doing the edit, and giving you a style to copy.",
    },
    {
      heading: "Why the style matters more than the tool",
      text: "Two creators can film the same tip and get very different videos. One cuts on every breath with a whoosh between points. The other holds the shot, adds one clean callout and lets the line land. Neither is better. But the fast cut ruins a personal story, and the quiet one buries a hype clip.",
    },
    {
      lead: "Pick by what you filmed, not by what's popular.",
      text: `Start with the job of the video: teach, tell a story, announce, argue or hype. Then choose the style that does that job. This table covers the ${styleCount} styles we built into Clipiro Autopilot, each modelled on an edit that's popular on Reels. You can use it as a checklist even if you edit by hand.`,
    },
    {
      type: "table",
      caption: `${styleCount} Reels edit styles, what makes each one recognisable, and what to use it for`,
      columns: ["Style", "The look", "Signature moves", "Best for"],
      rows: AUTO_EDIT_TEMPLATES.map((t) => [t.label, t.trend ?? "", (t.moments ?? []).join(", "), t.best]),
    },
    {
      heading: "How to choose in 30 seconds",
      text: "Play your take back once with the sound on and ask which of these it sounds like.",
    },
    {
      lead: "You're explaining something.",
      text: "One idea, calmly told: Premium Talker. Several quick points: Whip Reset, which resets the zoom on each new point so people can feel the list moving.",
    },
    {
      lead: "You're making a statement.",
      text: "A hot take wants Behind the Head, where the hook word sits behind you. An announcement wants Toggle Reveal or Small Text Zoom, which both make people wait a beat for the news.",
    },
    {
      lead: "You're telling a story.",
      text: "If it's personal, try Raw Premium first: dead air gone, small captions, no music. If it has places and scenes, Cinematic Story gives it room to breathe.",
    },
    {
      lead: "You're bringing energy.",
      text: "Velocity for fitness, hype and big claims. Glitch Gamer for gaming and tech. Desi Bold if you speak Hindi or Hinglish: big yellow hook text with an emoji, zoom-in cuts and dhol hits on the key moments.",
    },
    {
      heading: "How to get the style without editing it yourself",
      text: `Clipiro Autopilot turns one raw take of you talking into a finished vertical or 16:9 video in the style you choose. ${LIVE ? "It's available now on every plan, including the free one." : "It's coming soon to every plan, including the free one."} This is how it works.`,
    },
    {
      lead: "1. Drop your take.",
      text: "Upload up to 3 minutes of footage, or 1 minute on the free plan. Don't tidy it first. Pauses, ums and repeated lines are the parts it removes.",
    },
    {
      lead: "2. Pick a style, or let the AI choose.",
      text: "Every style shows a preview on your own video, the trend it's based on and its signature moves. If you pick Let AI choose, Autopilot decides after it has listened to what you said.",
    },
    {
      type: "image",
      image: {
        src: `${dir}/step-2-styles.webp`,
        alt: "Autopilot's style gallery previewing ten styles on the same clip: Velocity, Premium Talker, Behind the Head, Whip Reset (selected), Small Text Zoom, Toggle Reveal, Raw Premium, Cinematic Story, Glitch Gamer and Desi Bold, followed by Let AI choose. Each tile shows the style's own caption look and the trend it's based on.",
        width: 1225,
        height: 255,
        caption: "Step 2: the same clip previewed in all ten styles.",
      },
    },
    {
      lead: "3. Check the plan.",
      text: "Before anything is charged you see what it will do: pauses, hook, captions, zooms, B-roll, graphics, sound effects, music and colour. Each has a switch. Love Whip Reset but not music? Turn music off.",
    },
    {
      lead: "4. Try another style on the same take.",
      text: "When the edit is done you can switch style, ask for changes in plain words such as \"more zooms\", or open it in Clipiro's editor and move any cut, caption or shot by hand.",
    },
    {
      type: "callout",
      tone: "note",
      title: LIVE ? "What it costs" : "What it will cost",
      text: `An edit uses Clip Minutes for the length of your take plus 5 AI credits. Behind the Head adds ${cutOutCredits} credits, because cutting you out from the background takes an extra step. Changing a finished edit costs 2 credits, and a failed edit is refunded. The free plan includes 3 Autopilot edits a month, at 720p with a watermark.`,
    },
    {
      heading: "It's December, so make the year recap too",
      text: `Some trends don't need you to talk at all. Autopilot's Trend montage cuts your clips and photos to the beat, up to ${MONTAGE_MAX_SEC} seconds. The one for this month is ${recap.label}: it opens on "I feel like I haven't done much this year", then proves it wrong with quick clips labelled by month. Give it ${recap.minItems} to ${recap.maxItems} clips or photos, in order.`,
    },
    {
      type: "image",
      image: {
        src: `${dir}/trend-montage.webp`,
        alt: "Autopilot's Trend montage screen, \"Cut your clips into a trending montage\": five trends to pick from (Year Recap, Then vs Now, Transformation Snap, Look Transition and Timestamps Vlog), a drop area for 4 to 20 clips or photos, and a Year Recap panel with a hook line field and a price of 1 Clip Minute plus 2 credits.",
        width: 1425,
        height: 510,
        caption: "Trend montage: pick a trend, add clips in order, write your own hook line if you like.",
      },
    },
    {
      lead: "The other formats.",
      text: `${montageNames} work the same way. A montage uses Clip Minutes for its length plus ${MONTAGE_CREDITS} credits, and on the free plan it counts as one of your 3 monthly edits.`,
    },
    {
      type: "table",
      caption: "YouTube's test and Clipiro Autopilot: what each one is for (December 2026)",
      columns: ["", "YouTube's AI editing test", "Clipiro Autopilot"],
      rows: [
        ["How you direct it", "Chat, in English", "Pick a style and approve a plan, then ask for changes in plain words"],
        ["New visuals", "No, it only edits your footage", "Optional AI B-roll, which you can switch off"],
        ["Edit it by hand afterwards", "Yes, on the timeline", "Yes, in Clipiro's editor"],
        ["Who can use it", "Selected creators in 14 countries", LIVE ? "Every Clipiro plan" : "Coming soon to every Clipiro plan"],
      ],
      sources: [
        { label: "YouTube Help Community, test features and experiments, 9 Dec 2026", href: "https://support.google.com/youtube/thread/18138167" },
        { label: "Social Media Today, 10 Dec 2026", href: "https://www.socialmediatoday.com/news/youtube-tests-conversational-ai-editing-tools/877032/" },
      ],
    },
    {
      type: "callout",
      tone: "tip",
      title: "Test two styles, not ten",
      text: "Take one video and make it twice: once in the style you'd normally choose and once in its opposite, such as Raw Premium against Whip Reset. Post them a week apart and compare how long people watch. That tells you more than copying whatever is trending today.",
    },
    {
      type: "cta",
      heading: LIVE ? "Put your next take in a new style" : "See the styles before Autopilot opens",
      body: LIVE
        ? "Drop in one raw take, pick a style and approve the plan. The free plan includes 3 edits a month."
        : "Have a look at what Autopilot does. Create a free account and we'll email you the day it opens.",
      label: LIVE ? AUTOPILOT.cta : "Take a look",
      href: LIVE ? AUTOPILOT.href : AUTOPILOT.page,
    },
  ],
  faqs: [
    {
      question: "What are the most popular Reels editing styles?",
      answer:
        "Styles you'll see a lot include speed-ramp edits, minimalist talking heads, text behind the speaker, whip-pan transitions with zoom resets, small text that zooms to fill the screen, toggle reveals, lo-fi raw edits and cinematic storytime. The right one depends on the video: fast cuts suit tips and hype, quieter edits suit stories.",
    },
    {
      question: "Does YouTube have an AI video editor?",
      answer:
        "YouTube is testing one. Since 9 December 2026 a limited group of creators can edit by chatting in English, through Edit assist in the YouTube Create app and Help me edit in Shorts. It organises and edits footage you already have and doesn't generate new visuals.",
    },
    {
      question: "How do you put text behind your head in a video?",
      answer: `The editor has to cut you out of the background, then place the text between the two layers. You can do that by hand with a masking tool, or use an AI style that does it for you. In Clipiro Autopilot it's called Behind the Head and ${LIVE ? "adds" : "will add"} ${cutOutCredits} credits to an edit.`,
    },
    {
      question: "How do I make a year recap Reel?",
      answer:
        "Choose one clip or photo per month, put them in order, open on a line that sets up the surprise, and cut every clip to the beat at about a second each. Month labels help people follow along. Keep the whole thing under a minute.",
    },
  ],
  closing:
    "AI can now do most of the clicking in an edit. Knowing which edit you want is still your job, and it's the part viewers notice. Pick the style that fits what you filmed, try its opposite once, and keep the one people finish.",
};
