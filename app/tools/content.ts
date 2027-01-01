// Marketing copy for the public tool pages at /tools/<slug>.
//
// Kept separate from featureLinks.ts on purpose: that file is the link graph
// (title, in-app href, slug) shared with the dashboard, this one is page copy
// that only the marketing site reads. Same split as app/help/articles.ts and
// app/legal/documents.ts.
//
// Every slug in ALL_TOOLS must have an entry here — see the coverage test in
// app/tools/content.test.ts.

import { CAPTION_TEMPLATES } from "@clipiro/shared/caption-templates";
import { FREE_TIER_MONTHLY_BONUS_MINUTES, TIER_MAX_AUTOCLIP_SOURCE_SECONDS, type TierId } from "@/lib/plans/tiers";
import { VOICE_SEED } from "@/lib/voices/catalog";
import { FREE_TOOL_DAILY_CAPS } from "@/lib/free-tools";
import { LIBRARY_VOICES } from "@/lib/voices/library";
import { AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { VIDEO_MODELS } from "@/lib/models/videoModels";
import { priceClip } from "@/lib/video-studio/pricing";

/** Counted, not typed: the caption library grows in weekly drops. */
const CAPTION_TEMPLATE_COUNT = CAPTION_TEMPLATES.length;

// Counted for the same reason, then rounded down: admins can switch single
// voices off at runtime (/admin/voices) without a deploy, so the exact number
// moves, and an overclaim is the worse error.
const ALL_VOICES = [...VOICE_SEED, ...LIBRARY_VOICES];
const VOICE_COUNT_FLOOR = Math.floor(ALL_VOICES.length / 50) * 50;
const VOICE_LANGUAGE_COUNT = new Set(ALL_VOICES.flatMap((v) => v.languages ?? [])).size;

/** The cheapest 5-second clip any plan can make in Video Studio. */
const VIDEO_CREDITS_FROM = Math.min(...VIDEO_MODELS.flatMap((m) => m.qualities.map((q) => priceClip({ modelId: m.id, quality: q.id, seconds: 5 })!.credits)));
const VIDEO_MODEL_NAMES = VIDEO_MODELS.map((m) => m.displayName).join(", ");

/** "30 minutes" / "1 hour" / "6 hours" — AutoClip's per-tier source-length cap. */
function sourceCap(tier: TierId): string {
  const minutes = TIER_MAX_AUTOCLIP_SOURCE_SECONDS[tier] / 60;
  if (minutes < 60) return `${minutes} minutes`;
  return minutes === 60 ? "1 hour" : `${minutes / 60} hours`;
}

export interface ToolStep {
  title: string;
  body: string;
}

export interface ToolBenefit {
  title: string;
  body: string;
}

export interface ToolFaq {
  question: string;
  answer: string;
}

export interface ToolContent {
  /** Page <h1>. Leads with the verb — this is what the visitor came to do. */
  h1: string;
  /** ISO date the page copy was last checked against the product. Shown on the page and used as the sitemap lastmod. */
  updatedAt: string;
  metaTitle: string;
  metaDescription: string;
  /**
   * One self-contained "Clipiro X is …" sentence, shown first in the hero.
   * AI answer engines quote the first sentence that stands on its own; the
   * lede is a pitch, so it never did that job.
   */
  definition: string;
  lede: string;
  steps: [ToolStep, ToolStep, ToolStep];
  benefits: ToolBenefit[];
  faqs: ToolFaq[];
}

const CREDITS_FAQ: ToolFaq = {
  question: "How do credits work?",
  answer:
    "Every plan shares one credit balance you can spend on any paid AI tool (AutoClip runs on separate Clip Minutes). Subscription credits refill each month and roll over up to 2× your monthly allowance; add-on credit packs never expire. Free tools never touch your balance.",
};

const CANCEL_FAQ: ToolFaq = {
  question: "Can I cancel anytime?",
  answer:
    "Yes. Plans are month-to-month with no lock-in, and there is a 3-day money-back guarantee on every paid plan. You keep access until the end of the period you have already paid for.",
};

const COMMERCIAL_FAQ: ToolFaq = {
  question: "Can I use the output commercially?",
  answer:
    "Yes. Every plan includes a commercial license, so you can monetize what you create on YouTube, TikTok, Instagram, or for client work.",
};

// The downloaders are free with a daily cap (lib/free-tools.ts); both share it.
const DOWNLOADER_DAILY_CAP = FREE_TOOL_DAILY_CAPS["youtube-downloader"];

const FREE_TOOL_FAQ: ToolFaq = {
  question: "Is this really free?",
  answer:
    "Yes — it spends no credits, on every plan including the free one. There is a generous daily limit per account so it stays fast for everyone.",
};

export const TOOL_CONTENT: Record<string, ToolContent> = {
  // ---------------------------------------------------------------- video --
  "video-editor": {
    h1: "Edit video in the browser, nothing to install",
    updatedAt: "2026-11-04",
    metaTitle: "Online Video Editor — Multi-Track Timeline",
    metaDescription:
      "Edit video in your browser with a multi-track timeline. Trim, layer, caption, and export in full resolution. No download, no install.",
    definition:
      "Clipiro's Video Editor is a multi-track timeline editor that runs in the browser: trim, layer audio, caption and export at full resolution with nothing to install.",
    lede: "A real multi-track timeline in a browser tab. Cut, layer audio, caption, and export at full resolution without downloading a thing.",
    steps: [
      { title: "Open the editor", body: "Start a project and drop in video, audio, or images — or pull something you already made from your asset library." },
      { title: "Build your timeline", body: "Stack tracks, trim clips, add captions and overlays, and scrub the preview until it lands the way you want." },
      { title: "Export", body: "Render at full resolution with no watermark on any paid plan, then download or send it straight to your next tool." },
    ],
    benefits: [
      { title: "Nothing to install", body: "Runs in the browser on any machine. No multi-gigabyte download, no plugin licences, no render farm." },
      { title: "Multi-track, not single-clip", body: "Layer video, music, voiceover, and text on separate tracks so you can adjust one without rebuilding the rest." },
      { title: "Connected to every other tool", body: "Anything you generate elsewhere in Clipiro — voiceovers, AI images, clipped highlights — drops straight onto the timeline." },
    ],
    faqs: [
      { question: "Do I need a powerful computer?", answer: "No. The heavy rendering happens on our servers, so the editor stays responsive on modest laptops. You need a current browser and a stable connection." },
      { question: "Is there a watermark?", answer: "The free plan watermarks exports. Every paid plan exports clean at full resolution." },
      COMMERCIAL_FAQ,
      CANCEL_FAQ,
    ],
  },

  "auto-clip": {
    h1: "Turn one long video into a week of clips",
    updatedAt: "2026-11-18",
    metaTitle: "AutoClip — Long Video to Short Clips with AI",
    metaDescription:
      `Drop in a podcast, stream, or interview and AutoClip finds the strongest moments, captions them, and cuts them to vertical. ${FREE_TIER_MONTHLY_BONUS_MINUTES} free minutes a month.`,
    definition:
      "Clipiro AutoClip is an AI clipper that turns a long video, such as a podcast, stream or interview, into captioned vertical clips, charging one Clip Minute per minute of source video.",
    lede: "Drop in a podcast, stream, or interview. AutoClip finds the moments worth posting, captions them, reframes them vertical, and hands back a set of ready-to-upload shorts.",
    steps: [
      { title: "Add your video", body: `Upload a file or paste a link from YouTube, Twitch, Vimeo, Loom, Google Drive or Dropbox. Paid plans take sources from ${sourceCap("creator")} up to ${sourceCap("studio")}, depending on your plan.` },
      { title: "AutoClip finds the moments", body: "It scans the transcript and the audio for self-contained, high-energy segments rather than slicing on a fixed timer." },
      { title: "Review and export", body: "Each clip arrives captioned and reframed to vertical. Keep what works, adjust anything in the editor, and export." },
    ],
    benefits: [
      { title: "Hours become minutes", body: "The slow part of clipping is watching everything back to find the good bits. That is the part AutoClip removes." },
      { title: "Captioned and reframed already", body: "Clips come out vertical with burned-in captions, so they are postable without another pass." },
      { title: "Priced per minute of video, not per clip", body: "One Clip Minute per minute of source, however many clips come out of it. Re-running the same video within 7 days is free." },
    ],
    faqs: [
      { question: "How long can the source video be?", answer: `The free Starter plan takes videos up to ${sourceCap("free")}, Creator up to ${sourceCap("creator")}, Pro up to ${sourceCap("pro")}, and Agency up to ${sourceCap("studio")}.` },
      // Plan minute grants are DB rows (prisma/seed.ts); content.test.ts checks these against the seed.
      { question: "How is AutoClip priced?", answer: `In Clip Minutes: one minute per minute of source video, however many clips it produces. Creator includes 200 minutes a month, Pro 400, and Agency 1,000. The free plan gets ${FREE_TIER_MONTHLY_BONUS_MINUTES} watermarked minutes a month.` },
      { question: "Can I edit the clips afterwards?", answer: "Yes. Every clip opens in the editor, so you can retime the cut, change the caption style, or swap the crop before exporting." },
      { question: "What source videos work best?", answer: "Anything with clear speech — podcasts, interviews, streams, lectures, reaction videos. Clean audio matters more than resolution." },
      { question: "Can I clip a Twitch stream?", answer: "Yes. Paste the link to a past broadcast or highlight and AutoClip imports it; a channel that is still live can be imported once the VOD is up. Streaming GTA 6? See the GTA 6 clip maker page at clipiro.com/gta-6-clip-maker." },
      COMMERCIAL_FAQ,
    ],
  },

  // Auto Edit's public name. Numbers mirror lib/auto-edit/billing.ts (a
  // server-only module, so they are restated here, not imported).
  autopilot: {
    h1: "Turn your raw take into a finished Reel",
    updatedAt: "2026-12-08",
    metaTitle: "Autopilot — AI Video Editor for Reels & Shorts",
    metaDescription:
      "Drop in one raw take. Clipiro Autopilot cuts pauses and retakes, adds captions, zooms, B-roll and music, and hands back a finished Reel, Short or YouTube video.",
    definition:
      "Clipiro Autopilot is an AI video editor that turns one raw take of up to 3 minutes into a finished Reel, Short or YouTube video with cuts, captions, zooms, B-roll, music and colour.",
    lede: "Film yourself once, as you are. Autopilot listens, plans the edit, shows you the plan, and does the editing a freelancer would: the dead air gone, your best line first, captions that pop, B-roll where you name something, music under your voice.",
    steps: [
      { title: "Drop your take", body: "Upload a video of up to 3 minutes (1 minute on the free plan) or pick one from your library. Add your own extra shots if you have them." },
      { title: "Approve the plan", body: "Pick one of 10 trending edit styles or let the AI choose after it has listened. You see what it will cut, zoom and add before anything is spent." },
      { title: "Post the edit", body: "Download it, open it in the editor to change anything by hand, or ask for changes in plain words. On paid plans it can go straight to Social Tracker: YouTube posts itself, Instagram and Facebook get a ready-to-post reminder." },
    ],
    benefits: [
      { title: "An editor's work, not a filter", body: "Silences, ums, false starts and retakes are cut, your strongest line opens the video, and every cut keeps captions in sync." },
      { title: "10 edit styles that are trending now", body: "Velocity, Whip Reset, Behind the Head, Cinematic Story and more, each copying an edit that's viral on Reels: its hook, transitions, pace, captions, sound and colour." },
      { title: "Looks and sounds finished", body: "Automatic colour correction, a cleaner voice and loudness set for social, with AI B-roll and music matched to the edit." },
      { title: "Every choice stays editable", body: "Autopilot builds a normal editor timeline, so any cut, caption, zoom or B-roll shot can be changed by hand afterwards." },
      { title: "Vertical or YouTube from one take", body: "Make a 9:16 Reel, Short or TikTok, or a 16:9 YouTube video with chapter cards and an end card." },
      { title: "Your brand, applied for you", body: "With a brand kit, every edit uses your caption style, colour and logo without you setting them each time." },
    ],
    faqs: [
      {
        question: "When can I use Autopilot?",
        answer: AUTO_EDIT_LIVE
          ? "Now, on every plan including the free one. Open Autopilot from the dashboard, drop in a take and approve the plan."
          : "Very soon. It is coming to every plan, including the free one, and we will email you the day it opens. You can already take a look at it from your dashboard.",
      },
      { question: "How long can my video be?", answer: "Up to 3 minutes on paid plans and 1 minute on the free plan. Autopilot is made for one take of you talking; for long videos such as podcasts and streams, use AutoClip to cut them into clips." },
      { question: "How is Autopilot priced?", answer: "Each edit uses Clip Minutes for the length of your take plus 5 AI credits. Trying another style on the same take costs 2 credits, and a failed edit is refunded in full. The free plan includes 3 Autopilot edits a month, watermarked at 720p." },
      { question: "Can I change the edit afterwards?", answer: "Yes. Ask for changes in plain words (\"more zooms\", \"cut the part about pricing\"), or open it in the editor, where every cut, caption and B-roll shot is a normal clip you can move or delete." },
      { question: "Does it work in Hindi and other languages?", answer: "Yes. Autopilot listens in the language you speak, including Hindi and Hinglish, and writes the captions in it." },
      { question: "Can I use my own B-roll?", answer: "Yes. Add up to 5 of your own clips or photos and Autopilot cuts to them where they fit, before it generates any AI B-roll." },
      { question: "Can Autopilot make a montage from several clips?", answer: "Yes. Trend montage cuts 2 to 20 of your clips or photos to the beat as a year recap, then vs now, transformation snap, look transition or timestamps vlog, with labels and music. It uses Clip Minutes for the length of the montage plus 2 AI credits." },
      COMMERCIAL_FAQ,
    ],
  },

  "cut-and-crop": {
    h1: "Cut and reframe a clip in under a minute",
    updatedAt: "2026-11-04",
    metaTitle: "Cut & Crop — Trim and Reframe Video Online",
    metaDescription:
      "Trim video to the exact moment and crop it to vertical, square, or wide. A fast single-purpose tool for when you already know the cut you want.",
    definition:
      "Clipiro's Cut & Crop is a single-purpose tool that trims a video to set in and out points and crops it to vertical, square or wide, with no timeline to set up.",
    lede: "For when you already know the ten seconds you want. Set the in and out points, pick an aspect ratio, export. No timeline to set up.",
    steps: [
      { title: "Upload your clip", body: "Drop in a file or reuse something from your asset library." },
      { title: "Set the cut and the frame", body: "Drag the in and out handles, then choose vertical, square, or widescreen and position the crop box." },
      { title: "Export", body: "Render it out at full quality, ready to upload or to carry into another tool." },
    ],
    benefits: [
      { title: "Faster than opening a timeline", body: "One clip, two decisions, done. The full editor is there when you need it — this is for when you do not." },
      { title: "Every aspect ratio that matters", body: "9:16 for Shorts, Reels, and TikTok, 1:1 for feeds, 16:9 for YouTube — switch between them without re-uploading." },
      { title: "Stitch as you go", body: "Join several trimmed clips into one sequence without leaving the tool." },
    ],
    faqs: [
      { question: "Does cropping lose quality?", answer: "You lose the pixels outside the crop box, as with any crop, but everything inside it is re-encoded at full quality with no additional compression pass." },
      { question: "Can I join multiple clips?", answer: "Yes — trim each one and stitch them into a single output before exporting." },
      CREDITS_FAQ,
      COMMERCIAL_FAQ,
    ],
  },





  "caption-studio": {
    h1: "Caption any video, then make every word yours",
    updatedAt: "2026-11-04",
    metaTitle: "Caption Studio — Templates, Edited Word by Word",
    metaDescription:
      `Upload a video in any shape, pick one of ${CAPTION_TEMPLATE_COUNT} caption templates, then edit, recolour and time every word. Export vertical, square and wide versions in one go.`,
    definition:
      `Clipiro's Caption Studio is a caption editor: pick one of ${CAPTION_TEMPLATE_COUNT} templates, fix and time every word, and export vertical, square and wide versions in one go.`,
    lede: "Auto-captions get you most of the way. Caption Studio is for the rest: pick a template, fix any word, make the ones that matter stand out, and export every shape you post in.",
    steps: [
      { title: "Bring your video", body: "Upload it or pick it from your asset library — vertical, horizontal, square or an odd crop. Choose the shape to work in, or keep its own." },
      { title: "Pick a template, then edit", body: "Your speech is transcribed and laid out in the template you pick. Retype any word, recolour it, make it bigger, box it, add an emoji or shift its timing." },
      { title: "Export every shape", body: "Tick 9:16, 4:5, 1:1, 16:9 or the original. The captions re-fit each shape, and the whole set renders for one credit." },
    ],
    benefits: [
      { title: "Every word is editable", body: "Not just the text: each word can carry its own colour, size, box, shake or emoji, and its own start and end time." },
      { title: "One look, every shape", body: "Style the captions once and preview them in three shapes side by side. Wide frames automatically get longer lines placed lower, so they never cover the subject." },
      { title: "Save your look", body: "Keep a style as your own template and start new projects with it — font, colours, size, position and motion included." },
    ],
    faqs: [
      { question: "What does it cost?", answer: "Transcribing uses Clip Minutes — one per minute of video. Exporting costs one credit for the whole set of shapes you pick, and is refunded if nothing renders. Caption files (SRT and VTT) are free." },
      { question: "Which templates can I use?", answer: `All ${CAPTION_TEMPLATE_COUNT} Clipiro caption templates, including Hindi-ready ones. Some templates need the Creator or Pro plan; the rest are free on every plan.` },
      { question: "Can I get the captions without burning them in?", answer: "Yes — download them as an SRT or VTT file and upload that to YouTube, LinkedIn or anywhere else that takes caption files." },
      { question: "How many looks can I save?", answer: "One on the free plan, three on Creator, five on Pro and ten on Agency." },
      CREDITS_FAQ,
      COMMERCIAL_FAQ,
    ],
  },

  // ------------------------------------------------------------------- ai --
  "ai-video-generator": {
    h1: "Make a video from words, a photo or the facts",
    updatedAt: "2027-01-01",
    metaTitle: "AI Video Generator: Clips, Long Videos, News",
    metaDescription:
      "Type an idea or add a photo and get an AI video clip. Join scenes into 30 or 45-second videos, or turn your facts into a Hindi or English news video.",
    definition:
      "Clipiro's Video Studio is an AI video generator that turns a prompt, a photo or your own facts into short clips, 30 and 45-second videos and news videos.",
    lede: "Describe a shot, choose a model and see the price before you press Generate. Add captions or open the result in the editor without downloading anything.",
    steps: [
      { title: "Describe it", body: "Write what happens in the shot, or start from a photo. Improve prompt can rewrite it for you." },
      { title: "Check the price", body: "Pick the model, length, shape and quality. The button shows the exact credits before you press it." },
      { title: "Use it", body: "Finished clips are saved to your Assets. Add captions, open them in the editor, or download." },
    ],
    benefits: [
      { title: `${VIDEO_MODELS.length} models in one place`, body: `${VIDEO_MODEL_NAMES}. Each shows what it is good at and what it costs, so you can try cheaply and finish in 1080p.` },
      { title: "30 and 45-second videos", body: "Write one idea and get a scene list. Edit any scene, use your own photos and clips for free, and remake one scene without paying for the rest again." },
      { title: "News videos from your facts", body: "Paste the facts and name the source. The script uses only what you wrote, you approve it first, and a Hindi or English voice reads it with captions." },
      { title: "You only pay for what works", body: "A clip that fails returns its credits on its own." },
    ],
    faqs: [
      { question: "How much does an AI video cost?", answer: `A 5-second clip starts at ${VIDEO_CREDITS_FROM} credits. The price depends on the model, quality and length, and is always on the button before you press it.` },
      { question: "Can I use it on the free plan?", answer: "Yes. Free accounts can make short clips with the lower-cost models, paid for with the free credits they already get. Long videos and news videos need the Creator plan, and one continuous long shot needs Pro." },
      { question: "Are the videos marked as AI?", answer: "Yes. Every clip carries a small \"AI-generated\" label in the corner and a note in the file, on every plan. Platforms like YouTube and Instagram also ask you to say when realistic video is AI-made." },
      { question: "What won't it make?", answer: "Sexual content, graphic violence, fake footage of real people or events, and videos that copy a real news channel. A refused request costs nothing." },
      { question: "Where do the facts in a news video come from?", answer: "Only from you. Clipiro doesn't look anything up. Sensitive subjects such as elections, disasters, deaths and crime can't use AI pictures, so you add your own or use plain cards." },
      CREDITS_FAQ,
    ],
  },

  "ai-image-generator": {
    h1: "Generate images and thumbnails without nine subscriptions",
    updatedAt: "2026-12-11",
    metaTitle: "AI Image Generator & Thumbnail Maker — Nine Models",
    metaDescription:
      "Make images and click-ready thumbnails with Flux 2, Seedream 5.0, GPT Image 2, Nano Banana Pro and more. Add your face or a video frame, get four options at once.",
    definition:
      "Clipiro's AI Image Generator is a text-to-image and thumbnail tool that runs nine models, including Flux 2, Seedream 5.0 and GPT Image 2, from one credit balance and follows your own images.",
    lede: "Nine models behind one prompt box and one credit balance. Guide them with your own images, make up to four options at once, or switch to Thumbnail Studio and turn a clip and a title into thumbnails people click.",
    steps: [
      { title: "Describe it, or start from an idea", body: "Write a prompt in English, Hindi or any language, or pick an idea from the gallery. The free prompt enhancer turns a short idea into a detailed one." },
      { title: "Guide it with your images", body: "Add a product shot, a pose, your face or a saved style. For thumbnails, pick one of your clips and its frame guides the design." },
      { title: "Pick the best, then keep going", body: "Get up to four options, then edit, upscale, remove the background, send one to the video editor or set it as your clip's cover." },
    ],
    benefits: [
      { title: "One subscription, not nine", body: "Access models that would otherwise each need their own plan, all drawing from the same credit balance." },
      { title: "Thumbnails from your own video", body: "Thumbnail Studio uses a frame from your clip and your face, adds a bold readable title, and sets the winner as the clip's cover in one click." },
      { title: "Your look, every time", body: "Save a style or a character once and reuse it, and apply your brand kit's colours and logo to any image." },
    ],
    faqs: [
      { question: "Which models are available?", answer: "Gemini 2.5 Flash Image, Seedream 5.0, GPT Image 2, Flux 2, Nano Banana 2, Ideogram 4, Krea 2, and Qwen Image 2.0. Nano Banana Pro is Agency-only." },
      { question: "Can I use my own photos as a reference?", answer: "Yes. Add up to four images from your Assets (a product, a pose, a style) and, in Thumbnail Studio, your face and a frame from one of your clips. Ideogram 4 and Krea 2 work from text only; every other model can use images." },
      { question: "How do thumbnails work?", answer: "Switch to Thumbnail, choose a clip (or an image), add your face and a short title, and pick a look such as Big reaction or Before / after. You get up to four thumbnails at YouTube (16:9) or Shorts (9:16) size, and can set any of them as the clip's cover." },
      { question: "How many credits does an image cost?", answer: "It depends on the model, and each image in a run is charged, so four images cost four times one. The price is shown before you generate, and failed images are refunded." },
      COMMERCIAL_FAQ,
      CREDITS_FAQ,
    ],
  },

  "ai-voiceover": {
    h1: "Narrate anything in a voice that sounds real",
    updatedAt: "2026-11-04",
    metaTitle: `AI Voiceover Generator — ${VOICE_COUNT_FLOOR}+ Voices`,
    metaDescription:
      `Turn a script into a natural-sounding voiceover with ${VOICE_COUNT_FLOOR}+ voices in ${VOICE_LANGUAGE_COUNT} languages. Captions sync in the editor.`,
    definition:
      `Clipiro's AI Voiceover is a text-to-speech tool that turns a script into natural-sounding audio, with ${VOICE_COUNT_FLOOR}+ voices in ${VOICE_LANGUAGE_COUNT} languages.`,
    lede: `Paste a script, pick from ${VOICE_COUNT_FLOOR}+ voices in ${VOICE_LANGUAGE_COUNT} languages, and get natural-sounding audio back in seconds — ready to caption in the editor.`,
    steps: [
      { title: "Paste your script", body: "Type or paste the text. Punctuation shapes the delivery, so commas and full stops are worth getting right." },
      { title: "Choose a voice", body: "Filter by language, accent, gender and style, and preview any voice before you spend a credit." },
      { title: "Generate", body: "Download the audio or send it straight to the editor, where captions can be generated in sync with it." },
    ],
    benefits: [
      { title: `${VOICE_COUNT_FLOOR}+ voices`, body: "Enough range to give different channels and formats their own identity instead of reusing one recognisable narrator." },
      { title: "Captions that match", body: "Because the timing comes from the generated audio, captions land on the word rather than near it." },
      { title: `${VOICE_LANGUAGE_COUNT} languages`, body: "Pick a native voice for each language to take the same script to a different audience." },
    ],
    faqs: [
      { question: "How many voices are there?", answer: `More than ${VOICE_COUNT_FLOOR}, across ${VOICE_LANGUAGE_COUNT} languages and a range of accents and styles. You can preview any voice before generating.` },
      { question: "Can I generate in other languages?", answer: `Yes — ${VOICE_LANGUAGE_COUNT} languages, with voices suited to each.` },
      COMMERCIAL_FAQ,
      CREDITS_FAQ,
    ],
  },

  "ai-face-swap": {
    h1: "Swap a face into a photo in seconds",
    updatedAt: "2026-11-04",
    metaTitle: "AI Face Swap for Photos",
    metaDescription:
      "Put one face onto the person in another photo with AI. Upload two images, confirm you have permission, and get the swapped photo back in seconds.",
    definition:
      "Clipiro's AI Face Swap is a photo tool that puts the face from one image onto the person in another, for images you have permission to use.",
    lede: "Put one face onto the person in another photo. Use clear, front-facing shots and the result blends into the original image.",
    steps: [
      { title: "Upload the target", body: "Add the photo you want to change." },
      { title: "Add the face", body: "Upload a clear, well-lit reference of the face to swap in. Front-facing works best." },
      { title: "Generate", body: "Confirm you have permission to use both faces, and the swapped photo saves to your asset library." },
    ],
    benefits: [
      { title: "Seconds, not an editing session", body: "No masking or manual blending — upload two photos and you're done." },
      { title: "Built-in consent check", body: "Every swap asks you to confirm you have permission to use the faces involved." },
      { title: "Straight into an edit", body: "Results drop into your asset library, ready for the timeline." },
    ],
    faqs: [
      { question: "Which plans include Face Swap?", answer: "Face Swap is available on Pro and Agency." },
      { question: "What makes a good reference photo?", answer: "A clear, well-lit, roughly front-facing shot with the whole face visible. Sunglasses, heavy shadow, and extreme angles all reduce quality." },
      { question: "Are there rules about whose face I can use?", answer: "Yes. Only swap faces you have permission to use. Creating misleading or non-consensual content is against the terms of service and will get an account suspended." },
      CREDITS_FAQ,
    ],
  },

  "ai-photo-editor": {
    h1: "Edit any photo by typing what to change",
    updatedAt: "2026-11-10",
    metaTitle: "AI Photo Editor — Edit Photos With a Prompt",
    metaDescription:
      "Upload a photo and describe the change. Swap backgrounds, fix lighting, erase objects, expand to 9:16 and upscale, with every version kept.",
    definition:
      "Clipiro's AI Photo Editor is a prompt-based photo editor: upload a photo, describe the change, and get the edited version back, with every version kept in your Assets.",
    lede: "Upload a photo, type what you want changed, and get the edited version back in seconds. Auto picks the right AI model for each instruction, and every version stays in your Assets.",
    steps: [
      { title: "Add a photo", body: "Upload a JPG, PNG or WebP up to 20 MB, or pick an image you already have in Assets." },
      { title: "Describe the change", body: "Type an instruction like \"put me on a sunset beach\", tap a preset, or paint over something to erase it." },
      { title: "Keep going", body: "Each edit becomes a new version. Compare before and after, go back to any version, and download the one you like." },
    ],
    benefits: [
      { title: "The right model, chosen for you", body: "Text changes go to a model that writes clean lettering, restyles to one built for style, and edits to people to one that keeps faces the same." },
      { title: "Made for thumbnails and posts", body: "Change backgrounds, fix lighting, expand a landscape photo to 9:16 and upscale it, without opening Photoshop." },
      { title: "Every version kept", body: "Nothing is overwritten. Each result is saved to your Assets, ready to use in the editor or on a clip." },
      { title: "Clear prices", body: "Edits start at 2 credits on Auto, background removal at 1, and you see the price before you press Edit." },
    ],
    faqs: [
      { question: "Which AI models does it use?", answer: "Auto chooses between Google Gemini 2.5 Flash Image, Qwen Image Edit, FLUX.1 Kontext and Seedream for each instruction. Pro and Agency plans can also pick Nano Banana 2, GPT Image 2 and Nano Banana Pro directly." },
      { question: "Will it change my face?", answer: "Auto sends edits to people to a model that keeps faces and identity unchanged, and adds \"keep everything else unchanged\" to your instruction. For the most careful results, describe only what should change." },
      { question: "Can I use it on the free plan?", answer: "Yes. Free accounts can make up to 10 edits a day with Auto, paid for with credits like any other tool." },
      { question: "What won't it do?", answer: "It refuses sexual or nude edits, edits of ID documents, money or official seals, and fake scenes of real public figures. A refused edit costs nothing." },
      CREDITS_FAQ,
      COMMERCIAL_FAQ,
    ],
  },

  "background-remover": {
    h1: "Cut the background out of any photo",
    updatedAt: "2026-11-04",
    metaTitle: "AI Background Remover for Images",
    metaDescription:
      "Cut the background out of a photo automatically — clean edges around hair, transparent PNG output ready to composite.",
    definition:
      "Clipiro's Background Remover is an AI tool that cuts the background out of a photo in one pass and returns a transparent PNG with clean edges around hair.",
    lede: "Remove the background from a photo in one pass, with edges clean enough around hair to composite straight onto something else.",
    steps: [
      { title: "Upload", body: "Add a PNG, JPG or WEBP image up to 10 MB." },
      { title: "Let it cut", body: "The subject is detected and separated automatically. No manual masking or green screen needed." },
      { title: "Export", body: "Download with a transparent background, or drop it onto a new background in the editor." },
    ],
    benefits: [
      { title: "One credit a photo", body: "Cheap enough to cut out every thumbnail subject, not just the important ones." },
      { title: "Holds up on hair", body: "The edges that usually betray a cutout — hair and fine detail — are where the model does its most careful work." },
      { title: "No green screen", body: "Shoot against whatever wall you have and remove it afterwards." },
    ],
    faqs: [
      { question: "Does it work on video?", answer: "Not yet — it works on still images (PNG, JPG, WEBP)." },
      { question: "What format is the output?", answer: "A transparent PNG, so you can composite the subject onto a new background." },
      CREDITS_FAQ,
      COMMERCIAL_FAQ,
    ],
  },

  "ai-voice-changer": {
    h1: "Keep your delivery, change whose voice it is",
    updatedAt: "2026-11-04",
    metaTitle: "AI Voice Changer — Transform Recorded Audio",
    metaDescription:
      "Convert a recording into a different voice while keeping your original delivery, timing, and emotion intact.",
    definition:
      "Clipiro's AI Voice Changer is a speech-to-speech tool that converts a recording into a different voice while keeping your timing, pauses and emphasis.",
    lede: "Record it yourself, then swap the voice. Your timing, pauses and emphasis survive the conversion — only the timbre changes.",
    steps: [
      { title: "Upload your recording", body: "Add audio or a video file. Clean input gives a cleaner conversion." },
      { title: "Pick the target voice", body: "Choose from the voice library and preview the result before committing credits." },
      { title: "Convert", body: "Download the new audio or send it to the editor to sit under your video." },
    ],
    benefits: [
      { title: "Your performance, kept", body: "Unlike text-to-speech, the pauses and emphasis are yours — the model changes timbre, not delivery." },
      { title: "Stay anonymous", body: "Narrate in your own voice without publishing it, which is the usual blocker for faceless channels." },
      { title: "One character, many videos", body: "Give a channel a consistent voice without needing the same person to record every script." },
    ],
    faqs: [
      { question: "How is this different from AI Voiceover?", answer: "Voiceover generates speech from written text. The Voice Changer converts an existing recording, so your own pacing and emphasis carry through." },
      { question: "Does background noise matter?", answer: "Yes. Clean input converts noticeably better — run noisy recordings through the Speech Enhancer first." },
      COMMERCIAL_FAQ,
      CREDITS_FAQ,
    ],
  },

  "ai-vocal-remover": {
    h1: "Split any track into vocals and instrumental",
    updatedAt: "2026-11-04",
    metaTitle: "AI Vocal Remover — Separate Vocals and Instrumental",
    metaDescription:
      "Split a track into clean vocal and instrumental stems with AI. Works on audio files and on the audio inside a video.",
    definition:
      "Clipiro's AI Vocal Remover is a stem splitter that separates a track into a clean vocal stem and an instrumental stem, from an audio file or a video's audio.",
    lede: "One pass gives you both stems: a clean backing track to build on, and an acapella lifted out of the finished mix.",
    steps: [
      { title: "Upload the track", body: "Add an audio file, or a video and it will work on the audio inside it." },
      { title: "Separate", body: "The model splits the mix into a vocal stem and an instrumental stem." },
      { title: "Download either stem", body: "Take one, take both, or send them into the editor as separate tracks." },
    ],
    benefits: [
      { title: "Both stems, one pass", body: "You get the instrumental and the acapella from a single run, not two separate jobs." },
      { title: "Works on video files", body: "No need to extract the audio first — hand it a video and it will find the track." },
      { title: "Clean enough to build on", body: "Separation is sharp enough that the instrumental holds up under a new vocal." },
    ],
    faqs: [
      { question: "Can I use the result commercially?", answer: "Your Clipiro plan includes a commercial licence for what you create, but that does not grant rights to music you do not own. Make sure you have permission for the underlying track." },
      { question: "Does it work on any genre?", answer: "Yes, though dense mixes with heavy effects on the vocal are harder to separate cleanly than sparse ones." },
      CREDITS_FAQ,
      CANCEL_FAQ,
    ],
  },

  "ai-speech-enhancer": {
    h1: "Make a bad room sound like a good one",
    updatedAt: "2026-11-04",
    metaTitle: "AI Speech Enhancer — Remove Noise, Improve Clarity",
    metaDescription:
      "Strip background noise, room echo, and hiss from a recording and bring the voice forward — rescue audio recorded in a bad room.",
    definition:
      "Clipiro's AI Speech Enhancer is an audio cleanup tool that removes background noise, room echo and hiss from a recording and brings the voice forward.",
    lede: "Background noise, echo and hiss come out; the voice comes forward. One pass, no EQ curves or compressor settings to learn.",
    steps: [
      { title: "Upload the recording", body: "Audio or video — it will work on the speech either way." },
      { title: "Enhance", body: "Noise, room reflections, and hiss are reduced while the voice is brought up and evened out." },
      { title: "Export", body: "Download the cleaned audio or send it straight into your edit." },
    ],
    benefits: [
      { title: "Rescues bad rooms", body: "Echo and air conditioning are the two things that make a recording sound amateur. Both come out." },
      { title: "Better source, better everything", body: "Cleaner audio improves caption accuracy, voice conversion, and AutoClip's moment detection downstream." },
      { title: "No audio engineering required", body: "One pass, no EQ curves or compressor settings to learn." },
    ],
    faqs: [
      { question: "Will it fix badly clipped audio?", answer: "It will improve it, but distortion from clipping is lost information — it cannot be fully recovered. Recording at a sensible level still matters." },
      { question: "Does it work on video files?", answer: "Yes. Upload the video and you get its cleaned-up audio back as an MP3, ready to drop under the video in the editor. Clips can be up to 90 seconds." },
      CREDITS_FAQ,
      COMMERCIAL_FAQ,
    ],
  },

  "subtitle-remover": {
    h1: "Erase burned-in captions and start over",
    updatedAt: "2026-11-14",
    metaTitle: "AI Subtitle Remover — Erase Hardcoded Captions",
    metaDescription:
      "Remove hardcoded subtitles from a video: AI finds the captions, or you mark them anywhere on screen. Recaption in your own style. Videos up to 10 minutes.",
    definition:
      "Clipiro's Subtitle Remover is an AI tool that erases burned-in subtitles from a video, found automatically or marked by you, so you can recaption it. Videos up to 10 minutes.",
    lede: "AI finds the burned-in captions and cleans them out where they appear — or you mark the text yourself, anywhere in the frame — so you can recaption in your own style instead of stacking text on text.",
    steps: [
      { title: "Upload the video", body: "Add the clip with the burned-in subtitles." },
      { title: "Show where the captions are", body: "Bottom third for most videos, or drag boxes over text anywhere on screen." },
      { title: "Remove", body: "The captions are cleaned out for as long as they are on screen, and the video saves to your library." },
    ],
    benefits: [
      { title: "Only where the text is", body: "Just the caption area is touched, only while captions are showing — the rest of the frame is left alone." },
      { title: "Captions anywhere", body: "Text in the middle or at the top? Mark it yourself and it is removed for the whole video." },
      { title: "Recaption in your own style", body: "Repurpose footage that arrived captioned without ending up with two competing sets of text." },
    ],
    faqs: [
      { question: "Which plans include it?", answer: "Subtitle Remover is available on Pro and Agency." },
      { question: "Does it work with busy backgrounds?", answer: "The bottom-third and marked-area modes rebuild the area from the pixels around it, so over busy backgrounds you may see a soft smudge. Where the tool offers AI erase, it rebuilds what was behind the text instead. If nothing is found or a run fails, you get your credits back." },
      CREDITS_FAQ,
      COMMERCIAL_FAQ,
    ],
  },

  "ai-brainstormer": {
    h1: "Never open a blank editor again",
    updatedAt: "2026-11-04",
    metaTitle: "AI Content Idea Generator for Creators",
    metaDescription:
      "Generate video ideas, hooks, and angles tailored to your niche and format — free, with a daily allowance on every plan.",
    definition:
      "Clipiro's AI Brainstormer is an idea generator that turns a description of your niche into short-form video ideas, each with a hook and an angle.",
    lede: "Describe your niche and get back ideas with hooks and angles written for short-form — not a list of topics you still have to figure out.",
    steps: [
      { title: "Describe your channel", body: "Your niche, your audience, the format you post in." },
      { title: "Generate ideas", body: "You get concepts with hooks and angles, not just single-line titles." },
      { title: "Make one", body: "Take an idea straight into AutoClip or the editor." },
    ],
    benefits: [
      { title: "Hooks, not just topics", body: "A topic is not a video. Each idea comes with an angle and an opening line." },
      { title: "Shaped to your niche", body: "Ideas are grounded in what you actually post about rather than generic advice." },
      { title: "Free to use", body: "No credits — free accounts get 5 runs a day and paid plans 50, enough to make it a habit." },
    ],
    faqs: [
      { question: "How much does it cost?", answer: "Nothing. Free accounts get 5 runs a day and paid plans get 50." },
      { question: "Can I use it for any niche?", answer: "Yes. The more specific your description, the more usable the output." },
      CREDITS_FAQ,
      CANCEL_FAQ,
    ],
  },

  // ----------------------------------------------------------------- free --
  "audio-balancer": {
    h1: "Fix one-sided audio in seconds",
    updatedAt: "2026-11-04",
    metaTitle: "Free Audio Balancer — Fix Uneven Stereo",
    metaDescription:
      "Fix audio that plays louder in one ear or only on one side. Free, no credits, no watermark.",
    definition:
      "Clipiro's Audio Balancer is a free tool that fixes audio playing louder in one ear or on only one side, returning both channels even. It uses no credits.",
    lede: "Playing loud in one ear, or missing a channel entirely? Upload the file and get both channels back, even. Free, and it costs no credits.",
    steps: [
      { title: "Upload", body: "Add the audio or video file with the uneven channels." },
      { title: "Balance", body: "The channels are evened out, and a one-sided recording is centred across both." },
      { title: "Download", body: "Take the corrected file, no watermark." },
    ],
    benefits: [
      { title: "Free on every plan", body: "Uses no credits, including on the free plan." },
      { title: "Fixes one-sided audio", body: "Recordings that came out entirely on the left or right are recovered to both channels." },
      { title: "Takes video files too", body: "Hand it a video file and you get the corrected audio back as an MP3." },
    ],
    faqs: [
      FREE_TOOL_FAQ,
      { question: "Will it fix audio recorded on only one channel?", answer: "Yes. A single-channel recording is redistributed across both so it plays evenly through headphones and speakers." },
      { question: "Is there a watermark?", answer: "No. Free tools export clean." },
      CANCEL_FAQ,
    ],
  },

  "video-compressor": {
    h1: "Get under the upload limit without looking like it",
    updatedAt: "2026-11-04",
    metaTitle: "Free Video Compressor — Reduce File Size Online",
    metaDescription:
      "Compress video to get under an upload limit while keeping it looking good. Free, no credits, no watermark.",
    definition:
      "Clipiro's Video Compressor is a free tool that shrinks a video file to fit an upload limit, with you choosing how much quality to trade for size. It uses no credits.",
    lede: "Large file slowing you down? Shrink it to share or upload — you choose how much quality to trade for size. Free, and it costs no credits.",
    steps: [
      { title: "Upload your video", body: "Drop in the file you need to make smaller." },
      { title: "Choose size vs quality", body: "Pick how small to go, and optionally a lower resolution for an even smaller file." },
      { title: "Download", body: "Take the smaller file — no watermark, no account tier required." },
    ],
    benefits: [
      { title: "Free on every plan", body: "No credits, on the free plan included." },
      { title: "Five clear levels", body: "From smallest file to best quality, plus resolutions from 1080p down to 240p." },
      { title: "Gets you under the limit", body: "Built for the case where a platform, an email, or a client portal will not accept what you have." },
    ],
    faqs: [
      FREE_TOOL_FAQ,
      { question: "How much smaller can it get?", answer: "It depends on the source. Files straight off a camera or screen recorder usually have the most headroom; already-compressed exports have less." },
      { question: "Which formats are supported?", answer: "All the common ones — MP4, MOV, WebM, and more." },
      CANCEL_FAQ,
    ],
  },

  "mp3-converter": {
    h1: "Pull clean audio out of any file",
    updatedAt: "2026-11-04",
    metaTitle: "Free MP3 Converter — Video and Audio to MP3",
    metaDescription:
      "Pull the audio out of a video or convert between audio formats. Free, no credits, no watermark.",
    definition:
      "Clipiro's MP3 Converter is a free tool that extracts the audio from a video, or converts any audio format, to MP3 at up to 320 kbps. It uses no credits.",
    lede: "Convert a video or any audio format to MP3 at the bitrate you choose, up to 320 kbps. Free, and it costs no credits.",
    steps: [
      { title: "Upload", body: "Add a video or an audio file in any common format." },
      { title: "Convert", body: "The audio is extracted and encoded to MP3." },
      { title: "Download", body: "Take the MP3 — no watermark, no credits spent." },
    ],
    benefits: [
      { title: "Free on every plan", body: "No credits, on the free plan included." },
      { title: "Video in, audio out", body: "Extract the audio from a video without opening an editor." },
      { title: "Feeds the other tools", body: "Convert first, then run it through the Speech Enhancer or the Vocal Remover." },
    ],
    faqs: [
      FREE_TOOL_FAQ,
      { question: "Which input formats work?", answer: "Common video and audio formats — MP4, MOV, WebM, WAV, M4A, FLAC and others." },
      { question: "Is there a watermark?", answer: "No. Free tools export clean." },
      CANCEL_FAQ,
    ],
  },

  "youtube-downloader": {
    // Positioned as importing your own videos for clipping, not as a generic
    // downloader: "YouTube downloader" queries come with DMCA complaints and a
    // results page of spam sites, and downloading breaches YouTube's terms
    // unless you hold the rights (2026-11 SEO audit).
    h1: "Import your YouTube video to clip it",
    updatedAt: "2026-11-04",
    metaTitle: "Import a YouTube Video for Clipping",
    metaDescription:
      "Bring a video from your own YouTube channel into Clipiro by link, then clip, caption and edit it. Free on every plan, no credits used.",
    definition:
      "Clipiro's YouTube Downloader is a free import tool that brings a video you own or have rights to into Clipiro by link, as video or MP3, ready to clip or edit.",
    lede: "Paste the link to a video you own or have the rights to, and get the file at the quality you choose, or just its audio as MP3, ready for AutoClip or the editor.",
    steps: [
      { title: "Paste the link", body: "Drop in the YouTube URL." },
      { title: "Pick a quality", body: "Choose the resolution you need." },
      { title: "Download", body: "Save the file, then upload it to AutoClip or the editor to start clipping." },
    ],
    benefits: [
      { title: "Free on every plan", body: `No credits used, on any plan including the free one: up to ${DOWNLOADER_DAILY_CAP} downloads a day.` },
      { title: "The first step of a clipping workflow", body: "Downloading is usually step one before AutoClip, and both live in the same account." },
      { title: "Quality you choose", body: "Grab the highest resolution available, or a smaller file if that is all you need." },
    ],
    faqs: [
      { question: "How much does a download cost?", answer: `Nothing. Downloads are free on every plan and use no credits; each account can download up to ${DOWNLOADER_DAILY_CAP} videos a day, each up to 20 minutes long.` },
      { question: "What am I allowed to download?", answer: "Only content you own or have permission to use. Downloading and reposting someone else's video without rights breaches YouTube's terms and, usually, copyright law — that is on you, not on the tool." },
      { question: "Can I send it straight to AutoClip?", answer: "Save the download, then upload it to AutoClip — or give AutoClip the YouTube link directly." },
      CANCEL_FAQ,
    ],
  },

  "instagram-downloader": {
    // Same positioning as the YouTube page: your own content, brought in to clip.
    h1: "Bring your Reels into Clipiro at original quality",
    updatedAt: "2026-11-04",
    metaTitle: "Import Instagram Reels and Posts for Editing",
    metaDescription:
      "Import your own public Instagram Reels, posts and IGTV videos by link at the best quality available, then recut and recaption them. Free, no credits used.",
    definition:
      "Clipiro's Instagram Downloader is a free import tool that brings your own public Reels, posts and IGTV videos into Clipiro by link, as the source file.",
    lede: "Paste the link to a public Reel, post or IGTV video you own or have the rights to, and import the source file rather than a screen capture. Free on every plan.",
    steps: [
      { title: "Paste the link", body: "Drop in the Instagram URL for a Reel, post, or IGTV video." },
      { title: "Fetch", body: "The media is pulled at the best quality available." },
      { title: "Download", body: "Save the video, or just its audio as MP3." },
    ],
    benefits: [
      { title: "Free on every plan", body: `No credits used, on any plan including the free one: up to ${DOWNLOADER_DAILY_CAP} downloads a day.` },
      { title: "Original quality", body: "Grabs the source file rather than a re-encoded screen capture." },
      { title: "Reels, posts, and IGTV", body: "One tool for all three formats." },
    ],
    faqs: [
      { question: "How much does a download cost?", answer: `Nothing. Downloads are free on every plan and use no credits; each account can download up to ${DOWNLOADER_DAILY_CAP} videos a day, each up to 20 minutes long.` },
      { question: "What am I allowed to download?", answer: "Only your own content, or content you have permission to use. Reposting someone else's video without rights breaches Instagram's terms and, usually, copyright law." },
      { question: "Does it work on private accounts?", answer: "No — only publicly accessible posts." },
      CANCEL_FAQ,
    ],
  },
};

export function getToolContent(slug: string): ToolContent | undefined {
  return TOOL_CONTENT[slug];
}

