import { SchemaType, type FunctionDeclaration } from "@google/generative-ai";

// Which tools the model is told about, per request (PRD S8-6).
//
// Every tool's description is sent again on every model round, and with all
// of them that was most of what a message cost. On the web the model now gets
// a small core, the groups the request's words point to, and `load_tools`:
// one line per other group, so it can ask for one it turns out to need. Its
// next round then has those tools. The Android app has few tools and gets all.
//
// Only what the model is TOLD changes. What may run is still decided by
// ./tools (the level, the plan, the person's switches), whatever was loaded.

export const GROUPS = {
  clips: "AutoClip and clips: make clips from a video, hooks, captions for a post, change how clips look, why something failed",
  organise: "Rename, copy, favourite, collections, folders, tags, archive, delete for good",
  posting: "Post or schedule to YouTube, Instagram, Facebook; the post calendar; connect an account; best time to post",
  analytics: "Views, followers, engagement, best and worst posts, audience, competitors, reports and share links",
  media: "AI and free tools: images, photo edits, background removal, face swap, voiceover, audio clean-up, vocals, voice changer, subtitle removal, cut and crop, compress, MP3, downloads",
  languages: "Translate and dub a clip into another language",
  brand: "The brand kit: logo, colours, fonts, intro and outro",
  settings: "Their language, notifications and other preferences; payments and invoices",
  captions: "Caption Studio: a captioned video from scratch, caption styles",
  autopilot: "Autopilot: a raw take edited for them, and changes to that edit",
  editor: "The video editor: a project's look, shape, speed, fades and titles; captions and their translation on the timeline; reframe, upscale, background removal, dub and B-roll on a clip; export to MP4 or 4K",
} as const;
export type Group = keyof typeof GROUPS;
export const ALL_GROUPS = Object.keys(GROUPS) as Group[];

/** Always sent: finding things, opening a page, help and the balance. */
export const CORE = new Set(["list_projects", "search_library", "list_assets", "get_clip", "open_page", "get_help", "get_balance"]);

/** The groups each tool that isn't core belongs to. Every tool is in CORE or here (tested). */
export const TOOL_GROUPS: Record<string, Group[]> = {
  find_hooks: ["clips"],
  show_caption: ["clips", "posting"],
  suggest_posting_time: ["posting", "clips"],
  create_clips: ["clips"],
  make_clips: ["clips"],
  change_clips: ["clips"],
  explain_failures: ["clips", "settings"],
  rename_item: ["organise"],
  duplicate_project: ["organise"],
  set_favourite: ["organise"],
  change_collection: ["organise"],
  organise_assets: ["organise"],
  delete_items: ["organise"],
  list_posts: ["posting"],
  connect_account: ["posting", "analytics"],
  schedule_posts: ["posting"],
  change_posts: ["posting"],
  get_stats: ["analytics"],
  top_posts: ["analytics"],
  get_audience: ["analytics", "posting"],
  list_competitors: ["analytics"],
  change_competitors: ["analytics"],
  share_report: ["analytics"],
  make_image: ["media"],
  edit_image: ["media"],
  swap_face: ["media"],
  make_voiceover: ["media"],
  edit_audio: ["media"],
  remove_subtitles: ["media"],
  cut_video: ["media"],
  free_tool: ["media"],
  list_payments: ["settings"],
  dub_clip: ["languages"],
  get_brand_kit: ["brand"],
  change_brand_kit: ["brand"],
  get_preferences: ["settings"],
  change_preferences: ["settings"],
  start_caption_project: ["captions"],
  start_autopilot: ["autopilot"],
  revise_autopilot: ["autopilot"],
  get_editor_project: ["editor"],
  edit_project: ["editor"],
  translate_captions: ["editor", "languages"],
  edit_clip_with_ai: ["editor"],
  export_project: ["editor"],
};

/**
 * Words that point to a group, in English, Hindi and Hinglish. A first guess
 * only: a miss costs one `load_tools` round, a wrong hit a few hundred tokens.
 */
const WORDS: Record<Group, RegExp> = {
  clips: /\b(clips?|shorts?|reels?|hooks?|openings?|autoclip|highlights?|moments?|captions?|subtitles? style|render|vertical|fail\w*|why did|cut (it|them) (up|into))\b|क्लिप|शॉर्ट|रील|हुक|clip(e|ein|s)? ban|kaat/i,
  organise: /\b(rename|renam|copy|duplicate|favou?rite|star|collection|folder|tag|archive|restore|delete|remove (the|my|this|that|these|those) (project|clip|file|asset|video)|trash|organi[sz]e|move (it|them|to))\b|नाम बदल|डिलीट|हटा(ओ|दो)? (प्रोजेक्ट|क्लिप)|delete kar|naam badal|ka naam|naam .{1,40} kar do|call (it|the \w+( one)?)|favourite|पसंदीदा/i,
  posting: /\b(post|posting|schedule|publish|upload to|youtube|instagram|insta|facebook|fb|calendar|connect|best time|when should i|going out)\b|पोस्ट|शेड्यूल|यूट्यूब|इंस्टा|daal do|dalo|post kar/i,
  analytics: /\b(views?|followers?|subscribers?|engagement|reach|watch time|stats|analytics|insights?|performance|how am i doing|doing|grow(th|ing)?|competitors?|audience|report|share link|best posts?|worst posts?|top posts?|did (best|worst)|worst|compare|track(ing)?|went (up|down)|dropp?ed)\b|व्यूज़?|फ़ॉलोअर|फॉलोअर|रिपोर्ट|views kitne|kaisa chal/i,
  media: /\b(images?|pictures?|photos?|pics?|thumbnail|poster|logo|background|bg|face ?swap|swap|voice ?over|voice|narrat|speech|noise|audio|vocals?|instrumental|karaoke|subtitles?|burn(ed|t)?[- ]in|trim|cut (the|my|this|first|last)|keep only|first \d+ seconds|crop|compress|smaller|mp3|convert|balance|download|youtu\.?be|instagram\.com|upscale|sharpen|expand|edit (the|my|this) (photo|image|picture))\b|इमेज|फ़ोटो|फोटो|तस्वीर|वॉइसओवर|आवाज़|बैकग्राउंड|background hata|photo|awaaz|aawaz/i,
  languages: /\b(dub|dubb(ed|ing)|translat\w*|spanish|hindi|tamil|telugu|marathi|bengali|french|german|portuguese|japanese|chinese|arabic|language version|in (english|another language))\b|डब|अनुवाद|dub kar|translate kar/i,
  brand: /\b(brand|logo|colou?rs?|font|intro|outro|watermark)\b|ब्रांड|लोगो|रंग/i,
  settings: /\b(language|notifications?|emails?|preferences?|settings?|invoices?|payments?|receipts?|billing history|turn (on|off)|mute|unsubscribe|newsletter|switch (clipiro|the app|it) to|app (in|me) \w+|\w+ me app)\b|भाषा|नोटिफ़िकेशन|सेटिंग|notification band/i,
  captions: /\b(caption studio|captioned video|caption style|caption template|subtitles? (on|to) (my|a|the) video|add captions)\b|कैप्शन स्टूडियो/i,
  autopilot: /\b(autopilot|auto edit|edit my (raw|take|footage)|raw (take|footage)|b-?roll)\b|ऑटोपायलट/i,
  editor: /\b(editor|timeline|export|4k|1080p|filters?|transitions?|cinematic|fade|aspect|shape|9:16|16:9|1:1|4:5|frame rate|fps|reframe|upscale|b-?roll|title|speed (it )?up|slow (it )?down|clean (up )?the voice|loudness|vlog|(add )?captions? (to|on) (my|the|this) \w+)\b|एडिटर|एक्सपोर्ट|टाइमलाइन|export kar|editor me/i,
};

/** The groups a request points to, from its words and the last turns of the conversation. */
export function groupsFor(text: string, recent: string[] = []): Set<Group> {
  const groups = new Set<Group>();
  for (const g of ALL_GROUPS) if (WORDS[g].test(text)) groups.add(g);
  // A follow-up ("yes", "the second one", "make it shorter") belongs to what came before.
  for (const r of recent) for (const g of ALL_GROUPS) if (WORDS[g].test(r)) groups.add(g);
  return groups;
}

/** Whether a tool is among those to tell the model about. */
export const inGroups = (name: string, groups: ReadonlySet<Group>) => CORE.has(name) || (TOOL_GROUPS[name] ?? []).some((g) => groups.has(g));

export const LOAD_TOOLS = "load_tools";

/** The one-line menu of the groups not loaded yet. Null once everything is. */
export function loadToolsDeclaration(loaded: ReadonlySet<Group>): FunctionDeclaration | null {
  const rest = ALL_GROUPS.filter((g) => !loaded.has(g));
  if (!rest.length) return null;
  return {
    name: LOAD_TOOLS,
    description: `Adds the tools for more of Clipiro. You can do far more than the tools you see now: before saying you can't do something, or sending them to a page, load the group it belongs to and use its tools. The groups:\n${rest.map((g) => `${g}: ${GROUPS[g]}`).join("\n")}`,
    parameters: {
      type: SchemaType.OBJECT,
      properties: { groups: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING, format: "enum", enum: rest }, description: "One or more groups." } },
      required: ["groups"],
    },
  };
}

/** Reads `load_tools`' arguments: the known groups it asked for. */
export const groupsAsked = (args: Record<string, unknown>): Group[] =>
  (Array.isArray(args.groups) ? args.groups : [args.groups]).filter((g): g is Group => typeof g === "string" && g in GROUPS);
