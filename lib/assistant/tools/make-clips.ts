import { SchemaType } from "@google/generative-ai";
import { CLIP_LENGTHS, MAX_CLIPS_PER_RUN, MAX_INSTRUCTIONS_CHARS } from "@clipiro/shared";
import type { AssistantActionItem } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { AUTOCLIP_ASPECTS } from "@/lib/autoclip-create-input";
import { billableSourceMinutes } from "@/lib/autoclip-pricing";
import { makesOneClip, sourceDurationError } from "@/lib/autoclip-source";
import { prisma } from "@/lib/prisma";
import { layoutTemplateFor, SPEAKER_MODES, type SpeakerMode } from "@/lib/speaker-modes";
import { int, str } from "./args";
import { pickCaptions, styleName } from "./caption-styles";
import type { ActionPayload, ActTool, Tool } from "./types";

// Starting an AutoClip run from the chat (PRD S4-2 to S4-4). The card shows the
// video, the settings and the exact minutes; the press starts it; the card then
// follows the run and ends with the best clips.
//
// ../autoclip-run.ts does the starting. It is loaded only then: it brings the
// render queue with it, and importing that starts its worker.

/** The row id of a video that isn't in Assets yet. */
const LINK = "link";

/** What a run is started with, besides its source. Everything else is AutoClip's own default. */
export interface RunChoices {
  count: number;
  length: (typeof CLIP_LENGTHS)[number]["id"];
  shape: (typeof AUTOCLIP_ASPECTS)[number];
  layout: SpeakerMode;
  /** A caption template id; null = no captions. */
  captions: string | null;
  focus: string;
}
export const choicesOf = (p: ActionPayload): RunChoices => p.choices as unknown as RunChoices;
type Ready = Awaited<ReturnType<ActTool["prepare"]>>;

const oneOf = <T extends string>(v: unknown, all: readonly T[], otherwise: T): T => (all.includes(v as T) ? (v as T) : otherwise);

function facts(c: RunChoices): NonNullable<AssistantActionItem["facts"]> {
  return [
    { key: "clips", value: String(c.count) },
    { key: "length", value: CLIP_LENGTHS.find((l) => l.id === c.length)!.label },
    { key: "shape", value: c.shape },
    { key: "layout", value: layoutTemplateFor(c.layout).label },
    { key: "captions", value: styleName(c.captions) },
    ...(c.focus ? [{ key: "focus" as const, value: c.focus }] : []),
  ];
}

const makeClips: ActTool = {
  level: "approve",
  feature: "auto-clip",
  clients: ["web"],
  creditsCoverMinutes: true,
  status: "Finding the video…",
  declaration: {
    name: "make_clips",
    description:
      "Make clips or Shorts from a long video (AutoClip): one of their videos in Assets, or a YouTube, Twitch, Vimeo, Drive or other video link they gave. Shows a card with the settings and the exact Clip Minutes; it starts only when they press the button. Don't ask about settings first: leave out whatever they didn't mention.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        assetId: { type: SchemaType.STRING, description: "The video's id, if you have it." },
        query: { type: SchemaType.STRING, description: "The words they called the video by (\"my interview video\": interview). Required whenever they said which video, unless you have its id; without both, their newest video is used." },
        link: { type: SchemaType.STRING, description: "A video link, exactly as they typed it in their own message." },
        count: { type: SchemaType.INTEGER, description: `How many clips, 1 to ${MAX_CLIPS_PER_RUN}, if they gave a number.` },
        length: { type: SchemaType.STRING, format: "enum", enum: CLIP_LENGTHS.map((l) => l.id), description: "short: under 30 s. standard: 15 to 60 s. long: over a minute." },
        shape: { type: SchemaType.STRING, format: "enum", enum: [...AUTOCLIP_ASPECTS], description: "9:16 unless they ask." },
        layout: { type: SchemaType.STRING, format: "enum", enum: [...SPEAKER_MODES], description: "How people are framed. split: two speakers stacked. gaming: facecam over gameplay. gaming_pip: gameplay with the cam in a corner. fit: nothing cropped." },
        captions: { type: SchemaType.STRING, description: 'A caption style by name, a colour or mood ("yellow", "minimal", "Hindi"), or "off".' },
        focus: { type: SchemaType.STRING, description: "Moments to look for inside the video, in their words (\"only the sixes\"). Not which video it is." },
      },
    },
  },

  prepare: async (ctx, args): Promise<Ready> => {
    const tier = await getUserTier(ctx.userId);
    const captions = pickCaptions(str(args.captions, 60), tier);
    if ("error" in captions) return captions;
    const choices: RunChoices = {
      count: int(args.count, 1, MAX_CLIPS_PER_RUN, 8),
      length: oneOf(args.length, CLIP_LENGTHS.map((l) => l.id), "standard"),
      shape: oneOf(args.shape, AUTOCLIP_ASPECTS, "9:16"),
      layout: oneOf(args.layout, SPEAKER_MODES, "auto"),
      captions: captions.id,
      focus: str(args.focus, MAX_INSTRUCTIONS_CHARS),
    };

    // The card promises what the run will make: one clip from under a minute.
    const choicesFor = (sec: number) => ({ ...choices, ...(makesOneClip(sec) ? { count: 1 } : {}) });

    const link = str(args.link, 2000);
    if (link) {
      const { isAllowedSourceUrl, probeSourceUrl, UNSUPPORTED_LINK_MESSAGE } = await import("@/lib/url-import");
      if (!isAllowedSourceUrl(link)) return { error: UNSUPPORTED_LINK_MESSAGE };
      const video = await probeSourceUrl(link).catch(() => null);
      if (!video) return { error: "That link couldn't be read. It may be private, region-locked or removed. They can upload the file instead." };
      if (video.isLive) return { error: "That stream is still live. It can be used once the broadcast has ended." };
      if (!video.durationSec) return { error: "That site doesn't say how long the video is, so the price can't be shown here. Call open_page auto-clip so they can paste the link there." };
      const problem = sourceDurationError(video.durationSec, tier);
      return problem ? { error: problem } : { payload: { ids: [LINK], link, title: video.title, seconds: video.durationSec, choices: choicesFor(video.durationSec) } };
    }

    const id = str(args.assetId, 64);
    const query = str(args.query, 80);
    const videos = await prisma.asset.findMany({
      where: { userId: ctx.userId, kind: "video", status: "ready", archivedAt: null, ...(id ? { id } : query ? { name: { contains: query, mode: "insensitive" } } : {}) },
      orderBy: { createdAt: "desc" },
      take: 1,
      select: { id: true, duration: true },
    });
    const video = videos[0];
    if (!video) {
      return { error: id || query ? "No video in Assets matches that. Look with list_assets, or ask which one." : "There are no videos in Assets yet. They can add one with the paperclip button next to the message box, or paste a link." };
    }
    if (!video.duration) return { error: "Clipiro doesn't know how long that video is, so the price can't be shown here. Call open_page auto-clip so they can start it there." };
    const problem = sourceDurationError(video.duration, tier);
    return problem
      ? { error: problem }
      : { payload: { ids: [video.id], choices: choicesFor(video.duration) }, ...(id || query ? {} : { note: "This is their newest video. If they named or described a different one, call make_clips again with its name in query." }) };
  },

  describe: async (ctx, p) => {
    const choices = choicesOf(p);
    const plan = (item: { id: string; label: string; detail?: string; minutes: number; free?: boolean } | null) => ({
      kind: "makeClips",
      title: "Make clips with AutoClip",
      ...(p.ids[0] === LINK ? {} : { href: `/dashboard/create/auto-clip?asset=${encodeURIComponent(p.ids[0] ?? "")}` }),
      items: item
        ? [{ id: item.id, label: item.label, ...(item.detail ? { detail: item.detail } : {}), cost: { minutes: item.minutes }, facts: [...facts(choices), ...(item.free ? [{ key: "free" as const, value: "" }] : [])] }]
        : [],
    });
    if (p.ids[0] === LINK) {
      return plan({ id: LINK, label: p.title as string, detail: new URL(p.link as string).hostname.replace(/^(www|m)\./, ""), minutes: billableSourceMinutes(p.seconds as number) });
    }
    const asset = await prisma.asset.findFirst({ where: { id: p.ids[0], userId: ctx.userId, kind: "video", status: "ready", archivedAt: null }, select: { id: true, name: true, duration: true, url: true } });
    if (!asset) return plan(null);
    // The same two ways a run is free as when it is charged (lib/autoclip-minutes.ts).
    const { findPaidRunOfSameSource, isFreeSampleRun } = await import("@/lib/autoclip-minutes");
    const free = !!(await findPaidRunOfSameSource(ctx.userId, asset.url, "")) || (await isFreeSampleRun(ctx.userId, asset.url, ""));
    return plan({ id: asset.id, label: asset.name, minutes: free ? 0 : billableSourceMinutes(asset.duration ?? 0), free });
  },

  perform: async (ctx, p, approved) => {
    const { startFromAsset, startFromLink } = await import("../autoclip-run");
    const id = p.ids[0]!;
    const started = id === LINK
      ? await startFromLink(ctx, { link: p.link as string, title: p.title as string, choices: choicesOf(p), quote: approved })
      : await startFromAsset(ctx, { assetId: id, choices: choicesOf(p), quote: approved });
    return "error" in started
      ? { items: { [id]: { state: "failed", note: "error", why: started.error } } }
      : { items: { [id]: { state: "done" } }, jobId: started.projectId, href: `/dashboard/projects/${encodeURIComponent(started.projectId)}` };
  },

  follow: async (userId, jobId, items) => (await import("../autoclip-run")).followRun(userId, jobId, items),
  result: async (userId, jobId) => (await import("./top-clips")).topClips(userId, { projectId: jobId }),
};

export const MAKE_CLIPS_TOOLS: Record<string, Tool> = { make_clips: makeClips };
