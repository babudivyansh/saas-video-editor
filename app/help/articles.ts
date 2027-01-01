// Help-center articles — same plain-data pattern as app/blog/posts.ts (no
// MDX/CMS pipeline; see that file's header note). Grouped by category for the
// index page.
//
// Plan numbers come from lib/plans/tiers.ts rather than being typed in: three
// of these articles still promised "30 Clip Minutes a month" and "only kept
// clips are charged" weeks after both stopped being true.

import {
  AUTOCLIP_RERUN_FREE_WINDOW_DAYS,
  BONUS_MINUTES_EXPIRY_DAYS,
  FREE_TIER_MONTHLY_BONUS_CREDITS,
  FREE_TIER_MONTHLY_BONUS_MINUTES,
  FREE_TIER_SIGNUP_MINUTES,
  OVERFLOW_MINUTES_PER_CREDIT,
  SUBSCRIPTION_ROLLOVER_CAP_MULTIPLIER,
} from "@/lib/plans/tiers";
import { VIDEO_STUDIO_LIVE } from "@/lib/video-studio/launch";
import { FREE_TOOL_DAILY_CAPS } from "@/lib/free-tools";
import { ASSISTANT_DAILY, ASSISTANT_KEEP_DAYS, ASSISTANT_MONTHLY_PAID, MONEY_BACK_DAYS } from "@clipiro/shared";

export interface HelpArticle {
  slug: string;
  category: string;
  title: string;
  /** One-line lede shown on the article and in the index. */
  summary: string;
  /** The search-result description: a direct answer, 140–160 characters. */
  metaDescription: string;
  /** ISO date the article was last checked against the product. */
  updatedAt: string;
  paragraphs: { lead?: string; text: string }[];
}

export const HELP_CATEGORIES = [
  "Getting started",
  "Credits & billing",
  "Auto Clips",
  "Tools & editor",
  "Account & security",
] as const;

/** Listed once lib/video-studio/launch.ts is flipped. */
export const VIDEO_STUDIO_ARTICLE: HelpArticle = {
  slug: "video-studio",
  category: "Tools & editor",
  title: "Making AI videos in Video Studio",
  summary: "Short clips, 30 and 45-second videos, and news videos from your own facts.",
  metaDescription: "How to make AI clips, 30 or 45-second videos and news videos in Clipiro: what each costs, what happens when a clip fails, and what it won't make.",
  updatedAt: "2027-01-01",
  paragraphs: [
    { text: "Open AI Tools and choose Video Studio. It has three modes: Clip, Long video and News. Every button shows the credits before you press it." },
    { lead: "Clip.", text: "Describe one shot, or add a start image, then choose the model, length, shape and quality. You can make up to four versions at once. Finished clips are saved to your Assets." },
    { lead: "Long video.", text: "Write one idea and pick 30 or 45 seconds. We split it into scenes for free. Edit, reorder or remove scenes, and use your own photos and clips at no cost. Then make the scenes and join them. Remaking one scene charges only for that scene." },
    { lead: "News.", text: "Paste the facts and name the source. The script uses only what you wrote. Check it, tick the box to approve it, and choose a voice. If you change the script afterwards you approve it again, and the voice is made and charged again." },
    { lead: "Sensitive news.", text: "Elections, riots, disasters, deaths and crime can't use AI pictures. Use your own photos or clips, or plain cards." },
    { lead: "Cheaper first tries.", text: "Kling 4.5 Preview can make a low-cost draft. If you like it, press Finish in 1080p before the date shown on the clip; that is a second charge." },
    { lead: "If a clip fails.", text: "Its credits come back on their own. A scene of a long video is tried once more for free first. A clip that worked but isn't what you wanted isn't refunded." },
    { lead: "The AI label.", text: "Every video has a small \"AI-generated\" mark and a note in the file, on all plans. YouTube, Instagram and other platforms may also ask you to mark realistic AI video when you post." },
    { lead: "What it won't make.", text: "Sexual content, graphic violence, fake footage of real people or events, or videos that copy a real news channel. A refused request isn't charged, but several in a day pause Video Studio on your account for up to 24 hours." },
    { lead: "Report a problem.", text: "Every finished video has a Report button. It goes to our team." },
  ],
};

export const HELP_ARTICLES: HelpArticle[] = [
  {
    slug: "getting-started",
    category: "Getting started",
    title: "Getting started with Clipiro",
    summary: "From signup to your first clip in about five minutes.",
    metaDescription: `Sign up free, upload a long video and AutoClip returns captioned vertical clips in minutes. New accounts start with ${FREE_TIER_SIGNUP_MINUTES} Clip Minutes and need no card.`,
    updatedAt: "2026-11-04",
    paragraphs: [
      { text: `Create an account with your email or Google. New accounts start on the free plan with ${FREE_TIER_SIGNUP_MINUTES} Clip Minutes, then get ${FREE_TIER_MONTHLY_BONUS_MINUTES} watermarked Clip Minutes and ${FREE_TIER_MONTHLY_BONUS_CREDITS} AI credits every month, so you can try Auto Clips and the AI tools before paying anything.` },
      { lead: "Upload a video.", text: "From the dashboard, open Auto Clips and upload a long-form video — a podcast episode, webinar, stream VOD, or YouTube export. Uploads support large files via chunked upload, so a spotty connection won't restart you from zero." },
      { lead: "Let Auto Clips analyze it.", text: "The AI transcribes your video, scores the strongest moments, and proposes a shortlist of clips with captions and smart reframing for vertical formats. A run costs one Clip Minute per minute of your video, however many clips it finds." },
      { lead: "Review, tweak, export.", text: "Trim a clip's edges, restyle captions, or open it in the full editor for deeper changes. Exported clips land in your Clips library, ready to download and post." },
      { text: "The in-app product tour (Dashboard → restart tour from Settings) walks through all of this interactively." },
    ],
  },
  {
    slug: "how-credits-work",
    category: "Credits & billing",
    title: "How Clip Minutes and credits work",
    summary: "The two balances, what each pays for, and when they expire.",
    metaDescription: "Clipiro has two balances: Clip Minutes pay for AutoClip, one per minute of source video, and AI credits pay for the other tools. Unused allowances roll over.",
    updatedAt: "2026-11-04",
    paragraphs: [
      { text: "Your account has two balances. Clip Minutes pay for Auto Clips: 1 minute per minute of video you upload, however many clips it makes. AI credits pay for everything else — the AI tools and dubbing. Both are shown in the top bar." },
      { lead: "Clip Minutes.", text: `A 45-minute podcast uses 45 Clip Minutes whether you ask for 3 clips or 20. Re-running the same video within ${AUTOCLIP_RERUN_FREE_WINDOW_DAYS} days is free, and a run that fails is refunded in full. If you run out, you can top up, or tick the option to pay the rest in AI credits (${OVERFLOW_MINUTES_PER_CREDIT} minutes = 1 credit).` },
      { lead: "AI credits.", text: "Each tool shows its cost before you run it. Tools that work on audio or text are priced by length — for example, voiceover costs 1 credit per 250 characters — so short jobs cost less." },
      { lead: "Buckets.", text: `Each balance can hold bonus (signup, promos and rewards — used first, they expire after ${BONUS_MINUTES_EXPIRY_DAYS} days), subscription (refilled monthly with your plan) and purchased top-ups (never expire while your account is active). Spending drains them in that order, so nothing expiring is wasted.` },
      { lead: "Rollover.", text: "Unused subscription minutes and credits roll over month to month, up to twice your monthly allowance." },
      { lead: "Refunds on failure.", text: "If a job fails partway, the unused portion of what you were charged is automatically refunded. Every movement appears in your billing history." },
      { text: "Running low mid-month? Buy a minute pack or a credit pack from Billing → Top Up." },
    ],
  },
  {
    slug: "free-plan-limits",
    category: "Credits & billing",
    title: "Starter (free) plan limits",
    summary: "What's included free, and what upgrading unlocks.",
    metaDescription: `The free plan includes ${FREE_TIER_MONTHLY_BONUS_MINUTES} watermarked Clip Minutes and ${FREE_TIER_MONTHLY_BONUS_CREDITS} AI credits a month, the free utilities and 720p exports. Paid plans remove the watermark.`,
    updatedAt: "2026-11-04",
    paragraphs: [
      { text: `The free plan includes ${FREE_TIER_MONTHLY_BONUS_MINUTES} watermarked Clip Minutes and ${FREE_TIER_MONTHLY_BONUS_CREDITS} AI credits every month (plus ${FREE_TIER_SIGNUP_MINUTES} Clip Minutes when you sign up), a storage quota for uploads, and watermarked auto-clip exports capped at 720p. Free minutes and credits expire after ${BONUS_MINUTES_EXPIRY_DAYS} days.` },
      { lead: "Watermark.", text: "Free exports carry a small Clipiro watermark in the corner. Paid plans remove it and export at full resolution." },
      { lead: "Storage.", text: "Uploads count against your plan's storage quota. Delete old source videos from Assets to free space — exported clips you've downloaded are safe to clear." },
      { text: "Upgrading from the Pricing page takes effect immediately: your subscription minutes and credits arrive on the spot and the watermark disappears from new exports." },
    ],
  },
  {
    slug: "auto-clips-walkthrough",
    category: "Auto Clips",
    title: "Auto Clips, step by step",
    summary: "Every setting on the Auto Clips screen and what it does.",
    metaDescription: "Every AutoClip setting explained: clip length and count, aspect ratio and smart reframing, caption style, silence and filler-word removal, and AI instructions.",
    updatedAt: "2026-11-04",
    paragraphs: [
      { lead: "Clip length & count.", text: "Set a min/max duration (15–60s is the sweet spot for Reels and Shorts) and how many candidates you want. The run costs the same however many clips you ask for: one Clip Minute per minute of source video." },
      { lead: "Aspect & reframing.", text: "Pick 9:16, 1:1, or 16:9. Smart reframing tracks faces and speakers so vertical crops stay centered on who's talking; tune zoom strength, tracking speed, and smoothness if the defaults feel too tight or too loose." },
      { lead: "Captions.", text: "Choose a caption style before analysis, or restyle any clip afterwards. Animated word-by-word captions are available on every style." },
      { lead: "Cleanup options.", text: "Silence removal trims dead air; filler-word removal cuts the ums and likes. Both are per-run toggles." },
      { lead: "Instructions.", text: "The instructions box steers the AI's selection — try \"focus on actionable advice\" or \"find the funniest exchanges\"." },
      { text: "After analysis you land on the review screen: keep, trim, or drop each candidate. Only kept clips are rendered, and dropping one doesn't change the cost." },
    ],
  },
  {
    slug: "export-and-watermark",
    category: "Tools & editor",
    title: "Exporting and render quality",
    summary: "Formats, resolutions, and why an export might look different from the preview.",
    metaDescription: "Clipiro exports H.264 MP4 at full resolution, or 4K from the editor on Pro and Agency. Starter (free) exports are 720p with a small watermark.",
    updatedAt: "2026-11-04",
    paragraphs: [
      { text: "Exports render server-side with FFmpeg at your project's aspect ratio — 1080×1920 for 9:16 — as H.264 MP4 with AAC audio, ready for every major platform." },
      { lead: "Starter plan.", text: "Exports are capped at 720p with a corner watermark. Paid plans export full-resolution and clean, and Pro and Agency can export editor projects in 4K." },
      { lead: "Preview vs export.", text: "The editor canvas approximates some things (text shadows blur softer in preview, effects use CSS stand-ins), but positions, timings, captions, filters, effects, and transitions are all burned into the export for real." },
      { text: "Renders run on a queue — you can leave the page and the job keeps going. Finished clips appear in your Clips library with a download link." },
    ],
  },
  {
    slug: "ai-tools-overview",
    category: "Tools & editor",
    title: "The AI tools, at a glance",
    summary: "What each tool in the toolbox does and roughly what it costs.",
    metaDescription: "What each Clipiro AI tool does and costs: credits by length or per output, shown before you run it. The compressor, MP3 converter and balancer are free.",
    updatedAt: "2026-11-21",
    paragraphs: [
      { text: "Beyond Auto Clips, the Tools section covers one-shot jobs: background remover, speech enhancement, vocal remover, voice changer, voiceover generation, image generation, face swap, subtitle remover, and downloaders for your own social content." },
      { lead: "Costs.", text: "Each tool page shows its credit cost before you run it. Duration-based tools (audio/video processing) scale with input length; generation tools charge per output." },
      { lead: "Free tools.", text: "The compressor, MP3 converter, and audio balancer are free and don't touch your credit balance." },
      { lead: "Video tools.", text: "AutoClip turns a long video into captioned vertical clips and is billed in Clip Minutes, not credits. Caption Studio, Cut & Crop and the browser video editor work on videos you already have; the YouTube and Instagram downloaders bring in videos from your own channels at no cost." },
      { lead: "AI audio tools.", text: "Voiceover turns a script into speech, the voice changer re-voices a recording, the speech enhancer cleans up noisy audio, and the vocal remover splits vocals from the instrumental. These are priced by length, so a short clip costs less than a long one." },
      { lead: "AI image and video tools.", text: "The image generator, photo editor, background remover and face swap charge per result. The subtitle remover erases burned-in captions from a video so you can caption it again in your own style. The brainstormer suggests content ideas for your niche." },
      { lead: "Downloader limits.", text: `The downloaders use no credits on any plan, up to ${FREE_TOOL_DAILY_CAPS["youtube-downloader"]} downloads a day per account. Only download videos you own or have the right to reuse.` },
      { lead: "Failed jobs.", text: "A failed AutoClip run or export returns its Clip Minutes to your balance automatically. If any tool takes credits and delivers nothing because of an error on our side, contact support and we'll restore them." },
      { text: "If a tool is temporarily disabled you'll see a notice instead of a charge — this happens during upstream provider incidents and resolves without action from you." },
    ],
  },
  ...(VIDEO_STUDIO_LIVE ? [VIDEO_STUDIO_ARTICLE] : []),
  {
    slug: "clipiro-ai-assistant",
    category: "Tools & editor",
    title: "Clipiro AI, your assistant",
    summary: "What you can ask it, what it can see, and its daily limits.",
    metaDescription: `Ask Clipiro AI to make Shorts, find hooks, write captions, pick a posting time or check your balance. Free on every plan, with ${ASSISTANT_DAILY.free} messages a day on Starter.`,
    updatedAt: "2026-12-14",
    paragraphs: [
      { text: "Clipiro AI is a chat that knows your Clipiro account. Open it from the round chat button at the bottom right of any dashboard page, from the button at the top, or in the Android app. It's one conversation, so you can start on your computer and carry on from your phone. If you don't see it on the web yet, it hasn't reached your account: we're opening it up gradually." },
      { lead: "What you can ask.", text: "Find the strongest hooks in a project, write a caption for a clip, work out when to post, search your projects and Assets, check your Clip Minutes and AI credits, or find out why something failed. Ask in the language you like, including Hindi and Hinglish." },
      { lead: "Making clips.", text: "On the web, add a video with the paperclip next to the message box, paste a link, or name one from your Assets, and ask for Shorts. You can say how many, how long, the layout, the caption style and what to look for. A card shows those settings and the exact Clip Minutes, and it starts when you press Start. It never takes more than the card showed. You can leave the page: the card shows your clips when they're ready, and we notify you. If you're short of minutes, you can pay the difference in AI credits or top up." },
      { lead: "Changing clips.", text: "Ask for another caption style or colour, a different layout or shape, or a few seconds off the start or end, for up to 10 clips at once. They render again when you press Start. It's free, up to 10 times a day for each clip." },
      { lead: "Posting.", text: "With a paid plan and a connected account, ask it to post or schedule clips, for example \"post my top 3 clips this week at good times\". One card lists every post with its account, time, caption and privacy, and nothing is posted until you press Post. It can also tell you what's going out, move a post, change its caption, try a failed one again or cancel one. Until Meta approves Clipiro, Instagram and Facebook posts are yours to post when the time comes, and we remind you. If an account isn't connected, it gives you a button to sign in with YouTube, Instagram or Facebook yourself, and you come back to the chat." },
      { lead: "Your numbers.", text: "With a paid plan, ask how your accounts are doing, why something went up or down, which posts did best or worst, who follows you, or how you compare with competitors. The numbers are the same ones the Social Tracker shows, and it says so when there isn't enough data to explain a change. It can also start or stop tracking a competitor, make a read-only share link for a client, or make a PDF or CSV report; those wait for you to press the button too." },
      { lead: "The AI and free tools.", text: "Ask for an image, a photo edit, a background removed, a face swap, a voiceover, cleaner speech, vocals taken out, a voice changed, subtitles removed, a video cut or cropped, a file compressed or turned into an MP3, or a YouTube or Instagram video downloaded. It uses the files in your Assets (attach a new one with the paperclip). The card shows the price before anything runs, and it can never charge more than that; if a job fails, your credits come back. Face Swap also asks you to tick that you may use both faces. The finished file is in Assets, and the card has Download, Open in editor and, for a video, Use in a post." },
      { lead: "Languages, brand and settings.", text: "Ask it to dub a clip into another language (Pro and up; the card shows the price by the clip's length), to start a Caption Studio project from a video, to change your brand kit's colours, font, logo or caption style, or to change Clipiro's language and which emails you get. Brand kit and settings changes happen at once, with an Undo button." },
      { lead: "In the video editor.", text: "Press Ctrl+K (Cmd+K on a Mac) in the editor and choose Ask Clipiro AI, or ask from anywhere and name the project. It can change the look (a filter, colour, transitions, fades, speed, the shape, a title) in one step with Undo, translate the captions for free, and run the editor's AI tools: captions (Clip Minutes), smart reframe, upscale, background removal, dubbing (Pro and up for the last three) and AI B-roll. Those show a card with the price first, and the result lands on your timeline. It can export too, in 1080p or, on Pro and up, 4K for videos up to 5 minutes; it exports the last saved version. If you have unsaved changes when it edits the project, the editor asks which version to keep, so nothing is lost." },
      { lead: "Several steps at once.", text: "Ask for a whole job, like \"clip my podcast, caption the clips in Hindi and schedule the best three\". It says its plan, starts the first step, and takes the next one once that card has finished." },
      { lead: "Tidying up.", text: "On the web it can also rename projects and clips, copy an edit, and sort clips and files into favourites, collections, folders, tags and the archive. Those happen straight away, with an Undo button that works for 24 hours. We're switching on making, changing and tidying gradually, so it may only offer you a button to the right page for now." },
      { lead: "What it won't do by itself.", text: "It never spends your minutes or credits, or deletes anything for good, on its own. It shows a card with exactly what it would do, and nothing happens until you press the button on it; typing \"yes\" doesn't count, and the card expires after 15 minutes. Posting works the same way: nothing goes out until you press Post on the card. It never needs your password, a code or your card number, so don't type them in the chat." },
      { lead: "This project, this clip.", text: "Open the chat while you're looking at a project, clip or file and it knows what \"this one\" means. Remove the label above the message box if you'd rather it didn't." },
      { lead: "Limits.", text: `Chatting is free: ${ASSISTANT_DAILY.free} messages a day on the Starter plan, and ${ASSISTANT_DAILY.paid} a day (${ASSISTANT_MONTHLY_PAID.toLocaleString("en-US")} a month) on paid plans, shared between the web and the app.` },
      { lead: "Your messages.", text: `Messages are answered by Google Gemini and kept for ${ASSISTANT_KEEP_DAYS} days. "New chat" deletes the conversation straight away. Clipiro AI can make mistakes, so check anything important, and use Report under a reply if something is wrong with it.` },
    ],
  },
  {
    slug: "two-factor-authentication",
    category: "Account & security",
    title: "Setting up two-factor authentication",
    summary: "Protect your account with an authenticator app and recovery codes.",
    metaDescription: "Turn on two-factor authentication in Settings → Security with any TOTP app (Google Authenticator, 1Password, Authy), and keep your one-time recovery codes safe.",
    updatedAt: "2026-11-21",
    paragraphs: [
      { text: "Go to Settings → Security and choose Enable two-factor authentication. Scan the QR code with any TOTP app (Google Authenticator, 1Password, Authy) and confirm with a code to switch it on." },
      { lead: "Recovery codes.", text: "You'll get one-time recovery codes at setup — store them somewhere safe. Each works exactly once if you lose access to your authenticator." },
      { lead: "How login changes.", text: "After your password (or Google sign-in), you'll be asked for a 6-digit code. Codes are single-use within their time window." },
      { lead: "Running low on codes.", text: "You get 10 recovery codes. If you've used some, generate a fresh set from Settings → Security; the new set replaces the old one, so any unused old codes stop working." },
      { lead: "Turning it off.", text: "Disabling two-factor needs your password (or an emailed code if you sign in with Google) and a current code from your authenticator or a recovery code, so a stolen session alone can't remove it." },
      { lead: "New phone.", text: "Moving to a new phone? Most authenticator apps can transfer accounts. If yours can't, sign in with a recovery code, turn two-factor off, then turn it on again and scan the new QR code." },
      { text: "Lost both your authenticator and recovery codes? Contact support from your account email and we'll verify ownership manually." },
    ],
  },
  {
    slug: "api-keys",
    category: "Account & security",
    title: "Using API keys",
    summary: "Create scoped keys and automate clipping from your own code.",
    metaDescription: "Create read or read+write Clipiro API keys in Settings → API keys, then start AutoClip jobs and fetch clips from your own code. Revoke keys any time.",
    updatedAt: "2026-11-21",
    paragraphs: [
      { text: "Settings → API keys lets you mint keys with read or read+write scopes and an optional expiry of 1 to 365 days. You confirm with your password (or an emailed code) before a key is created. The full key is shown once at creation — copy it then." },
      { lead: "Limits.", text: "You can have up to 10 active keys. Send the key as a Bearer token in the Authorization header. Reading needs the read scope; creating projects and starting runs needs write." },
      { lead: "What the API covers.", text: "Create a project, start an AutoClip run on it, then poll the project's clips until they're completed and download them. See the API docs page for endpoints, examples, and rate limits." },
      { lead: "Billing.", text: "An API run is charged exactly like one started in the dashboard: Clip Minutes are taken when you submit it, and a run that fails on our side returns them." },
      { lead: "Safety.", text: "Keys are rate-limited per key and can be revoked instantly from the same page. Revoke immediately if a key leaks — usage counts on the page help you spot anything unexpected." },
    ],
  },
  {
    slug: "refunds-and-cancellation",
    category: "Credits & billing",
    title: "Refunds and cancelling your plan",
    summary: "How cancellation works and when purchases are refundable.",
    metaDescription: "Cancel any Clipiro plan from Billing and keep access until the paid period ends. Paid plans carry a 3-day money-back guarantee; refunds return through Razorpay.",
    updatedAt: "2026-11-21",
    paragraphs: [
      { text: "Cancel any time from the Billing page. Your plan stays active until the end of the paid period; after that you move to the free Starter plan. Subscription minutes and credits are removed when the subscription ends, while pack minutes and credits never expire." },
      { lead: "Money-back window.", text: `A new subscription, a renewal or a pack can be refunded in full within ${MONEY_BACK_DAYS} days if you haven't used any of the minutes or credits it gave you. Read the full refund policy for the exact terms.` },
      { lead: "Technical failures.", text: "If minutes or credits were taken and no result was delivered because of an error on our side, they come back to your balance automatically. If one didn't, contact support and we'll restore it or refund its value." },
      { lead: "Rollover.", text: `While you're subscribed, unused monthly minutes and credits roll over up to ${SUBSCRIPTION_ROLLOVER_CAP_MULTIPLIER}× your monthly allowance.` },
      { lead: "Changing plan.", text: "Switching plans starts a new term on the new plan, and the minutes and credits already on your account come with you. Switching is not refunded in money." },
      { text: "Approved refunds go back to the payment method you used, through Razorpay: UPI and wallets usually take 1–3 business days, net banking 3–7, and cards 5–10 depending on your bank." },
    ],
  },
];

export function getHelpArticle(slug: string): HelpArticle | undefined {
  return HELP_ARTICLES.find((a) => a.slug === slug);
}
