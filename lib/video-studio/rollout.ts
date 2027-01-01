import { ROLLOUT_STAGES, type RolloutStage } from "@/lib/video-studio/stages";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { tierAtLeast, type TierId } from "@/lib/plans/tiers";

// Who can use Video Studio, and how much the whole site may spend on it a day.
// Admin-editable (Config row), so launch and rollback need no deploy. Starts at
// "admins": nothing reaches customers until someone moves the stage.

export { ROLLOUT_STAGES, type RolloutStage };

export interface VideoStudioConfig {
  stage: RolloutStage;
  dailyCapUsd: number;
  /** No new clips until then: the provider's balance ran out (lib/video-studio/guard.ts). */
  pausedUntil: string | null;
}
export const VIDEO_STUDIO_DEFAULTS: VideoStudioConfig = { stage: "admins", dailyCapUsd: 25, pausedUntil: null };
export const VIDEO_STUDIO_CONFIG_KEY = "video_studio";

export function parseVideoStudioConfig(value: string | null | undefined): VideoStudioConfig {
  try {
    const raw = JSON.parse(value ?? "{}") as Partial<VideoStudioConfig>;
    return {
      stage: ROLLOUT_STAGES.includes(raw.stage as RolloutStage) ? (raw.stage as RolloutStage) : VIDEO_STUDIO_DEFAULTS.stage,
      dailyCapUsd: typeof raw.dailyCapUsd === "number" && raw.dailyCapUsd >= 0 ? raw.dailyCapUsd : VIDEO_STUDIO_DEFAULTS.dailyCapUsd,
      pausedUntil: typeof raw.pausedUntil === "string" && !Number.isNaN(Date.parse(raw.pausedUntil)) ? raw.pausedUntil : null,
    };
  } catch {
    return VIDEO_STUDIO_DEFAULTS;
  }
}

export const isPaused = (c: VideoStudioConfig, now = Date.now()) => !!c.pausedUntil && Date.parse(c.pausedUntil) > now;

/** Read from Postgres every time: switching off must take effect at once. */
export async function getVideoStudioConfig(): Promise<VideoStudioConfig> {
  const row = await prisma.config.findUnique({ where: { key: VIDEO_STUDIO_CONFIG_KEY } });
  return parseVideoStudioConfig(row?.value);
}

export async function setVideoStudioConfig(patch: Partial<VideoStudioConfig>): Promise<VideoStudioConfig> {
  const next = parseVideoStudioConfig(JSON.stringify({ ...(await getVideoStudioConfig()), ...patch }));
  const value = JSON.stringify(next);
  await prisma.config.upsert({ where: { key: VIDEO_STUDIO_CONFIG_KEY }, update: { value }, create: { key: VIDEO_STUDIO_CONFIG_KEY, value } });
  return next;
}

export function stageAllows(stage: RolloutStage, who: { isAdmin: boolean; tier: TierId }): boolean {
  if (stage === "off") return false;
  if (who.isAdmin) return true;
  if (stage === "admins") return false;
  return stage === "all" || tierAtLeast(who.tier, "pro");
}

/** Can this user open Video Studio right now? */
export async function canUseVideoStudio(userId: string, tier: TierId): Promise<boolean> {
  try {
    const [config, user] = await Promise.all([
      getVideoStudioConfig(),
      prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    ]);
    return stageAllows(config.stage, { isAdmin: user?.role === "ADMIN", tier });
  } catch (e) {
    logger.error("video-studio", "couldn't read the rollout setting", e);
    return false;
  }
}
