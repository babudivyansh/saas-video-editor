import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import type { Prisma, VideoStudioProject } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { tierAtLeast, type TierId } from "@/lib/plans/tiers";
import { ownMedia, projectView } from "@/lib/video-studio/projects";
import { recordBlocked } from "@/lib/video-studio/misuse";
import { NEWS_SHOT_SECONDS, NEWS_TIER, checkNewsShots, checkNewsText, newsSettings, newsVoiceCredits, type NewsText } from "@/lib/video-studio/news";
import { checkNewsTopic, writeNews } from "@/lib/video-studio/news-writer";
import { newsTextOf, newsVoice, readyTrack, storedNews, type StoredNews } from "@/lib/video-studio/news-voice";
import { LONG_SECONDS, checkLongSettings, isAiScene, type Scene } from "@/lib/video-studio/project";
import { fail } from "@/lib/video-studio/request";
import type { ResolvedVoice } from "@/lib/voices/registry";

// The news half of the long-video routes: writing the script from the user's
// facts, saving edits, and every check before anything is charged.

const planNeeded = () => fail("News videos aren't on your plan.", 403, { code: "plan_required", requiredTier: NEWS_TIER });
const allWords = (n: NewsText) => [n.headline, n.script, n.source, n.facts].filter(Boolean).join("\n");

async function topicProblem(userId: string, words: string, projectId?: string): Promise<NextResponse | { sensitive: boolean }> {
  const verdict = await checkNewsTopic(words);
  if (verdict.ok) return { sensitive: verdict.sensitive };
  if ("unavailable" in verdict) return fail("We can't check news text right now. Nothing was charged. Try again in a few minutes.", 503);
  await recordBlocked(userId, "news", verdict.reason, { projectId, text: words.slice(0, 500) });
  return fail(verdict.reason, 422, { code: "policy_blocked" });
}

/** Facts in, script and shot list out. Free. */
export async function createNews(user: { userId: string; tier: TierId }, body: Record<string, unknown>): Promise<NextResponse> {
  if (!tierAtLeast(user.tier, NEWS_TIER)) return planNeeded();
  const seconds = Number(body.targetSeconds);
  if (!LONG_SECONDS.some((s) => s === seconds)) return fail("Choose 30 or 45 seconds.");
  const check = checkNewsText(body, seconds, "start");
  if (!check.ok) return fail(check.error);
  const { news } = check;
  const shape = checkLongSettings({ ...newsSettings("News", body.aspect as never), targetSeconds: seconds }, user.tier);
  if (!shape.ok) return fail(shape.error, 400);

  const topic = await topicProblem(user.userId, `${news.source}\n${news.facts}`);
  if (topic instanceof NextResponse) return topic;
  const draft = await writeNews(news.facts, news.language, seconds);
  if (!draft) return fail("We couldn't write a script that keeps to your facts. Try again, or add a little more detail.", 503);

  // Sensitive topics start on plain cards: only the user's own pictures may replace them.
  const scenes: Scene[] = draft.shots.map((prompt) => ({ id: randomUUID(), seconds: NEWS_SHOT_SECONDS, prompt: topic.sensitive ? "" : prompt, assetId: null, ...(topic.sensitive || !prompt ? { plain: true as const } : {}) }));
  const stored: StoredNews = { facts: news.facts, headline: draft.headline, voice: news.voice, sensitive: topic.sensitive };
  const project = await prisma.videoStudioProject.create({
    data: {
      userId: user.userId, type: "news", title: draft.headline, targetSeconds: seconds, language: news.language, sourceText: news.source, script: draft.script,
      settings: newsSettings(draft.headline, shape.settings.aspect) as unknown as Prisma.InputJsonValue, scenes: scenes as unknown as Prisma.InputJsonValue, news: stored as unknown as Prisma.InputJsonValue,
    },
  });
  return NextResponse.json({ project: await projectView(project) }, { status: 201 });
}

/** The columns for an edited headline, script, source or voice. Any change needs a new approval. */
export function newsEdit(p: VideoStudioProject, raw: Record<string, unknown>): { error: string } | { data: Prisma.VideoStudioProjectUpdateManyMutationInput } {
  const before = newsTextOf(p);
  const check = checkNewsText({ ...before, headline: raw.headline, script: raw.script, source: raw.source, voice: raw.voice }, p.targetSeconds, "edit");
  if (!check.ok) return { error: check.error };
  const n = check.news;
  const same = n.headline === before.headline && n.script === before.script && n.source === before.source;
  return { data: { title: n.headline || p.title, script: n.script, sourceText: n.source, news: { ...storedNews(p), headline: n.headline, voice: n.voice } as unknown as Prisma.InputJsonValue, ...(same ? {} : { approvedAt: null }) } };
}

export interface NewsPlan { news: NewsText; voice: ResolvedVoice; sensitive: boolean; needsVoice: boolean; voiceCredits: number }

/** Every rule a news video must meet before its voice and shots are made. */
export async function planNews(p: VideoStudioProject, scenes: readonly Scene[], body: { approved?: unknown }): Promise<NextResponse | NewsPlan> {
  if (body.approved !== true) return fail("Confirm that the script is accurate and that you may use the material.", 400, { code: "approval_needed" });
  const check = checkNewsText({ ...newsTextOf(p) }, p.targetSeconds, "make");
  if (!check.ok) return fail(check.error);
  const shots = checkNewsShots(scenes, p.targetSeconds);
  if (shots) return fail(shots);
  const media = await ownMedia(p.userId, scenes);
  if (scenes.some((s) => s.assetId && !media.has(s.assetId))) return fail("One of your photos or clips is no longer in your Assets.");
  const voice = await newsVoice(p.userId, check.news.voice);
  if (!voice) return fail("Choose a voice from the list. Cloned voices can't read the news.");
  const topic = await topicProblem(p.userId, `${allWords(check.news)}\n${scenes.filter((s) => s.plain).map((s) => s.prompt).join("\n")}`, p.id);
  if (topic instanceof NextResponse) return topic;
  if (topic.sensitive && !storedNews(p).sensitive) await prisma.videoStudioProject.update({ where: { id: p.id }, data: { news: { ...storedNews(p), sensitive: true } as unknown as Prisma.InputJsonValue } });
  if (topic.sensitive && scenes.some(isAiScene)) return fail(SENSITIVE_RULE, 422, { code: "own_media_needed" });
  const needsVoice = !readyTrack(p);
  return { news: check.news, voice, sensitive: topic.sensitive, needsVoice, voiceCredits: needsVoice ? newsVoiceCredits(check.news.script, voice.creditMultiplier) : 0 };
}

export const SENSITIVE_RULE = "This topic needs care, so it can't use AI pictures. Use your own photos or clips, or a plain card, for every shot.";
