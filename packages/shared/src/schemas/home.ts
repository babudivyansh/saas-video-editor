import { z } from "zod";

// Shapes for the Home tab (dashboard, tools catalogue, AI assistant). The
// mobile app reads these from mocks until Phase 5 adds /api/mobile/v1; the
// API must return exactly these, validated on both sides.

/** A clip as it appears in a strip of thumbnails. */
export const clipThumbSchema = z.object({
  id: z.string(),
  /** Virality score 0–100. */
  score: z.number().int().min(0).max(100),
  durationSec: z.number().int().nonnegative(),
  thumbnailUrl: z.string(),
});
export type ClipThumb = z.infer<typeof clipThumbSchema>;

export const homeSummarySchema = z.object({
  user: z.object({ name: z.string(), avatarUrl: z.string().nullable() }),
  clipMinutes: z.object({ remaining: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
  aiCredits: z.object({ remaining: z.number().int().nonnegative() }),
  clips: z.object({ total: z.number().int().nonnegative(), top: z.array(clipThumbSchema).max(4) }),
  projects: z.object({
    active: z.number().int().nonnegative(),
    rendering: z.number().int().nonnegative(),
    /** 0–100, average progress of the projects that are rendering; null when none are. */
    renderProgress: z.number().min(0).max(100).nullable(),
  }),
  /** Quest XP (lib/quest-config.ts on the web). */
  creator: z.object({ level: z.string(), xp: z.number().int().nonnegative(), nextLevelXp: z.number().int().positive() }),
  unreadNotifications: z.number().int().nonnegative(),
  /** Share of every paid referral, e.g. 20. */
  referralPercent: z.number().int().min(0).max(100),
  /**
   * The newest feature announcement (HOME-006: an admin's "featureReleases"
   * FeatureAnnouncement, published in the last 30 days), or null. Optional:
   * older servers don't send it.
   */
  announcement: z
    .object({
      id: z.string(),
      title: z.string(),
      body: z.string(),
      ctaLabel: z.string().nullable(),
      /** Where the button goes in the app, or null when it's web-only. */
      href: z.string().nullable(),
      /** The web page, for a button the app can't open itself. */
      webUrl: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
export type HomeSummary = z.infer<typeof homeSummarySchema>;

export const toolCategorySchema = z.enum(["video", "audio", "image"]);
export type ToolCategory = z.infer<typeof toolCategorySchema>;

/** What running a tool costs, as lib/tool-costs.ts prices it. */
export const toolCostSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("free") }),
  z.object({ kind: z.literal("clipMinutes") }),
  z.object({
    kind: z.literal("credits"),
    amount: z.number().int().positive(),
    /** "min" = per minute, "250 chars", "30 s"… null = per run. */
    per: z.string().nullable(),
    /** True when this is the cheapest option ("from 2 credits"). */
    from: z.boolean().default(false),
  }),
]);
export type ToolCost = z.infer<typeof toolCostSchema>;

export const toolSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Short name for the 4-up grid on Home. */
  shortName: z.string(),
  description: z.string(),
  category: toolCategorySchema,
  cost: toolCostSchema,
  /** Plan needed to use it; null = every plan. */
  requiredTier: z.enum(["pro"]).nullable(),
  recommended: z.boolean().default(false),
});
export type Tool = z.infer<typeof toolSchema>;

export const toolsResponseSchema = z.object({ tools: z.array(toolSchema) });

// ── Clipiro AI (mobile Phase 13; /api/mobile/v1/assistant) ───────────────

/** What a reply can show under its text. Each comes from a tool the model ran on the person's own data. */
/** Where a link card goes. The server builds every one of these; the model can't write a link. */
export const assistantLinkSchema = z.object({
  kind: z.enum(["page", "project", "clip", "asset", "help", "invoice", "connect"]),
  label: z.string(),
  detail: z.string().optional(),
  /** A path on this site. For `connect`, the endpoint that answers with the platform's sign-in address. */
  href: z.string().regex(/^\/(?!\/)/),
});
export type AssistantLink = z.infer<typeof assistantLinkSchema>;

/** One row of an action card: a project, a clip, a post… */
export const assistantActionItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  detail: z.string().optional(),
  cost: z.object({ minutes: z.number().int().optional(), credits: z.number().int().optional() }).optional(),
  /** Set once it has run. */
  state: z.enum(["done", "failed", "skipped"]).optional(),
  /** Why it wasn't done: still rendering, already like that, no longer there, cut off by a restart, or an error. */
  note: z.enum(["busy", "same", "gone", "interrupted", "error", "limit"]).optional(),
  /** The server's own words for it, when it has any: "The video has no speech we could find". */
  why: z.string().optional(),
  /** What will be done to it, setting by setting. `free` has no value: this one costs nothing. */
  facts: z.array(z.object({ key: z.enum(["clips", "length", "shape", "layout", "captions", "colour", "focus", "free", "when", "title", "caption", "hashtags", "privacy", "manual", "status", "expires", "period", "prompt", "model", "images", "voice", "quality", "script", "mode", "seconds", "format", "face", "freeTool", "language", "style", "emailOn", "emailOff", "font", "size", "textColour", "highlight", "outline", "shadow", "logo", "filter", "transition", "look", "fps", "loudness", "cleanVoice", "speed", "fade", "at"]), value: z.string() })).optional(),
});
export type AssistantActionItem = z.infer<typeof assistantActionItemSchema>;

/** Something Clipiro AI did, or is asking to do (lib/assistant/actions.ts). */
export const assistantActionSchema = z.object({
  id: z.string(),
  /** Picks the card's words in each language; `title` is the English, for a page that doesn't know it. */
  kind: z.string(),
  title: z.string(),
  name: z.string().nullable(),
  danger: z.boolean(),
  status: z.enum(["pending", "running", "done", "failed", "cancelled", "expired", "undone"]),
  items: z.array(assistantActionItemSchema),
  /** Before: where to do it by hand. After: where the result is. */
  href: z.string().nullable(),
  undoable: z.boolean(),
  /** 0–100 while a background job runs. */
  progress: z.number().nullable(),
  /** What that job is doing now. */
  stage: z.enum(["importing", "analyzing", "rendering"]).nullable().optional(),
  /** The clips it made or changed, once it's done. */
  result: z
    .object({
      projectId: z.string(),
      projectTitle: z.string(),
      clips: z.array(z.object({ id: z.string(), title: z.string(), score: z.number().nullable(), durationSec: z.number(), thumbnailUrl: z.string().nullable() })),
    })
    .nullable()
    .optional(),
  /** The files an AI or free tool made, once it's done (they're in Assets too). */
  files: z
    .array(
      z.object({
        /** The Assets row; null for a download that isn't kept (the downloaders). */
        assetId: z.string().nullable(),
        name: z.string(),
        kind: z.enum(["image", "audio", "video", "file"]),
        /** A short-lived address to show or play it. */
        url: z.string().nullable(),
        /** Where the Download button goes, on this site. */
        download: z.string().regex(/^\/(?!\/)/).nullable(),
      }),
    )
    .nullable()
    .optional(),
  /** It runs only if they tick that they may use these faces (Face Swap). */
  consent: z.boolean().optional(),
  /** They don't have enough for it. */
  short: z.object({
    unit: z.enum(["minutes", "credits"]),
    need: z.number(),
    have: z.number(),
    /** They can pay the missing minutes with this many AI credits, and have them. */
    gapCredits: z.number().int().positive().optional(),
  }).nullable(),
  /** About the last press: the card changed and needs another look, or Undo didn't work. */
  notice: z.enum(["changed", "undo_failed", "undo_changed"]).nullable(),
});
export type AssistantActionView = z.infer<typeof assistantActionSchema>;

/** hooks, caption, best_time and autoclip are the Android app's; the rest are web only (lib/assistant/cards.ts). */
export const assistantCardSchema = z.discriminatedUnion("type", [
  /** find_hooks: a project's strongest clips. */
  z.object({
    type: z.literal("hooks"),
    projectId: z.string(),
    projectTitle: z.string(),
    clips: z.array(z.object({ id: z.string(), title: z.string(), score: z.number().nullable(), durationSec: z.number(), thumbnailUrl: z.string().nullable() })),
  }),
  /** show_caption: a caption the assistant wrote, ready to copy or post. */
  z.object({ type: z.literal("caption"), clipId: z.string().nullable(), caption: z.string(), hashtags: z.array(z.string()) }),
  /** suggest_posting_time: from the person's own audience, or general guidance. */
  z.object({
    type: z.literal("best_time"),
    provider: z.enum(["youtube", "instagram", "facebook"]),
    /** Next occurrence, as an ISO time. */
    at: z.string(),
    label: z.string(),
    source: z.enum(["audience", "general"]),
  }),
  /** create_clips: an AutoClip run to set up. Nothing runs until the person starts it on the AutoClip screen. */
  z.object({ type: z.literal("autoclip"), assetId: z.string(), name: z.string(), durationSec: z.number().nullable(), estimatedMinutes: z.number().int() }),
  /** open_page, search_library, get_help…: places to go. */
  z.object({ type: z.literal("links"), items: z.array(assistantLinkSchema).min(1) }),
  /** Anything that changes something. Re-read from the database each time the conversation is opened. */
  z.object({ type: z.literal("action"), action: assistantActionSchema }),
  /** list_posts: posts on the calendar, with how each is doing. */
  z.object({
    type: z.literal("posts"),
    items: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        provider: z.string(),
        account: z.string(),
        status: z.string(),
        /** When it went out, or is due. ISO. */
        at: z.string().nullable(),
        thumbnailUrl: z.string().nullable(),
        permalink: z.string().nullable(),
      }),
    ),
  }),
  /** get_stats, top_posts: real numbers from the Social Tracker, with the period before, a daily line and posts. */
  z.object({
    type: z.literal("stats"),
    days: z.number().int(),
    /** "YouTube · Founders Pod", for each account counted. */
    accounts: z.array(z.string()),
    tiles: z.array(z.object({ metric: z.string(), value: z.number().nullable(), deltaPct: z.number().nullable() })),
    /** Views a day, all accounts together. */
    series: z.array(z.object({ date: z.string(), value: z.number() })).nullable(),
    posts: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        provider: z.string(),
        views: z.number().nullable(),
        engagementRate: z.number().nullable(),
        thumbnailUrl: z.string().nullable(),
        permalink: z.string().nullable(),
        publishedAt: z.string().nullable(),
      }),
    ),
  }),
  /** get_balance: what's left and where it went. */
  z.object({
    type: z.literal("balance"),
    plan: z.string(),
    minutes: z.number().int(),
    credits: z.number().int(),
    /** Spent over the last 7 days. */
    week: z.object({ minutes: z.number().int(), credits: z.number().int() }),
    /** AI credits over the last 30 days, most first. */
    creditsByTool: z.array(z.object({ label: z.string(), credits: z.number().int() })),
  }),
]);
export type AssistantCard = z.infer<typeof assistantCardSchema>;

/** One chat turn with Clipiro AI. */
export const assistantMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  createdAt: z.string(),
  cards: z.array(assistantCardSchema).optional(),
});
export type AssistantMessage = z.infer<typeof assistantMessageSchema>;

/** What the person has open, so "caption this one" works. The server checks it's theirs. */
export const assistantAboutSchema = z.object({ kind: z.enum(["project", "clip", "asset", "editor"]), id: z.string().min(1).max(64) });
export type AssistantAbout = z.infer<typeof assistantAboutSchema>;

export const assistantSendRequest = z.object({ text: z.string().trim().min(1, "Type a message").max(2000), about: assistantAboutSchema.optional() });
export type AssistantSendRequest = z.infer<typeof assistantSendRequest>;

/** Ready-made first requests; each has its words in messages/*.json. `upload` opens the file picker instead. */
export const ASSISTANT_SUGGESTIONS = ["upload", "link", "how", "shorts", "hooks", "caption", "time", "balance", "failed", "posts"] as const;
export type AssistantSuggestion = (typeof ASSISTANT_SUGGESTIONS)[number];

/** GET /assistant/messages: the conversation, oldest first, and today's allowance. */
export const assistantHistoryResponse = z.object({
  messages: z.array(assistantMessageSchema),
  /** Messages left today (20 a day on Free, 100 on paid plans). */
  remaining: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  /** Web only, for an empty conversation: what to offer this account first (lib/assistant/suggestions.ts). */
  suggestions: z.array(z.enum(ASSISTANT_SUGGESTIONS)).optional(),
});

/**
 * POST /assistant/messages streams newline-delimited JSON, one event a line:
 * text as it's written, cards as tools finish, then the saved reply (or an
 * error). The person's own message is saved before the stream starts.
 */
export const assistantStreamEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("user"), message: assistantMessageSchema }),
  z.object({ type: z.literal("text"), delta: z.string() }),
  /** A tool is running ("Looking at your projects…"). */
  z.object({ type: z.literal("status"), label: z.string() }),
  z.object({ type: z.literal("card"), card: assistantCardSchema }),
  z.object({ type: z.literal("done"), message: assistantMessageSchema, remaining: z.number().int().nonnegative() }),
  z.object({ type: z.literal("error"), error: z.string(), code: z.string().optional() }),
]);
export type AssistantStreamEvent = z.infer<typeof assistantStreamEvent>;
/** Messages a day, web and app together (PRD decision D3; was 200 on paid plans). */
export const ASSISTANT_DAILY = { free: 20, paid: 100 } as const;
/** And over 30 days, on paid plans. */
export const ASSISTANT_MONTHLY_PAID = 1500;
/** Chats are kept this long (decision A3). */
export const ASSISTANT_KEEP_DAYS = 90;

/**
 * The tools the app lists, in order, without prices: GET /api/mobile/v1/tools
 * fills `cost` and `requiredTier` from the web's lib/tool-costs.ts and drops
 * tools an admin switched off. `per`: the unit a duration/length-priced tool
 * charges by; `from`: the price is the cheapest option.
 */
export const TOOL_CATALOG: readonly (Omit<Tool, "cost" | "requiredTier"> & { per?: string; from?: boolean })[] = [
  { id: "autoclip", name: "AutoClip", shortName: "AutoClip", description: "Long video in, clips out", category: "video", recommended: false },
  { id: "cut-and-crop", name: "Cut & Crop", shortName: "Cut & Crop", description: "Trim and reframe a video", category: "video", recommended: false },
  { id: "voice-changer", name: "Voice Changer", shortName: "Voice Changer", description: "Swap your voice for another", category: "audio", recommended: false, per: "min" },
  { id: "subtitle-remover", name: "Subtitle Remover", shortName: "Subtitle Remover", description: "Erase burned-in captions", category: "video", recommended: false },
  { id: "face-swap", name: "AI Face Swap", shortName: "AI Face Swap", description: "Swap a face in a photo", category: "image", recommended: false },
  { id: "enhance-speech", name: "AI Speech Enhancer", shortName: "Speech Enhancer", description: "Studio-clean voice from any recording", category: "audio", recommended: false, per: "min" },
  { id: "vocal-remover", name: "AI Vocal Remover", shortName: "Vocal Remover", description: "Split vocals from music", category: "audio", recommended: false, per: "30 s" },
  { id: "background-remover", name: "Background Remover", shortName: "Background Remover", description: "Cut out the subject of a photo", category: "image", recommended: false },
  { id: "image-generator", name: "AI Image Generator", shortName: "Image Generator", description: "Generate images in seconds", category: "image", recommended: true, from: true },
  { id: "voiceover", name: "AI Voiceover", shortName: "Voiceover", description: "Natural narration from your script", category: "audio", recommended: true, per: "250 chars" },
  { id: "photo-edit", name: "AI Photo Editor", shortName: "Photo Editor", description: "Change a photo by describing it", category: "image", recommended: false, from: true },
  { id: "brainstormer", name: "AI Brainstormer", shortName: "Brainstormer", description: "Viral ideas for your niche", category: "video", recommended: true },
  { id: "youtube-downloader", name: "YouTube Downloader", shortName: "YouTube Downloader", description: "Save a YouTube video", category: "video", recommended: false },
  { id: "instagram-downloader", name: "Instagram Downloader", shortName: "Instagram Downloader", description: "Save an Instagram Reel", category: "video", recommended: false },
  { id: "video-compressor", name: "Video Compressor", shortName: "Video Compressor", description: "Shrink a video file", category: "video", recommended: false },
  { id: "audio-balancer", name: "Audio Balancer", shortName: "Audio Balancer", description: "Even out loud and quiet parts", category: "audio", recommended: false },
  { id: "mp3-converter", name: "MP3 Converter", shortName: "MP3 Converter", description: "Turn a video into an MP3", category: "audio", recommended: false },
];
