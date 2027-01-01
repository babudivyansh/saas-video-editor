import fs from "fs/promises";
import os from "os";
import path from "path";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { createRenderQueue, type RenderQueue } from "@/lib/render-queue";
import { parseS3Url } from "@/lib/s3-url";
import { saveToolResult } from "@/lib/tool-results";
import { prepareImage } from "@/lib/photo-edit/image-prep";
import { downloadS3ObjectToBuffer, downloadS3ObjectToFile } from "@/utils/s3-upload";
import { getMediaDurationSec, probeUploadedMedia, probeVideoStream, runFFmpegArgs } from "@/utils/ffmpeg-render";
import { getVideoModel } from "@/lib/models/videoModels";
import { joinArgs, type JoinInput } from "@/lib/video-studio/join-graph";
import { provenanceArgs, provenanceText } from "@/lib/video-studio/label";
import { frameSize, isAiScene } from "@/lib/video-studio/project";
import { newsLayer } from "@/lib/video-studio/news-render";
import { joinFailed, joinKeyOf, ownMedia, projectJobs, sceneJob, scenesOf, settingsOf } from "@/lib/video-studio/projects";

// Joins a long video's scenes into one file and saves it to Assets. Free: it
// runs on our own servers, on its own queue.

/** Behind the words of a plain card. */
const CARD_COLOUR = "0x0f172a";

interface JoinPayload { projectId: string; attempt: number }

export async function joinProject({ projectId, attempt }: JoinPayload): Promise<void> {
  // `attempt` is this worker's claim, as in lib/video-studio/finish.ts.
  const claim = { id: projectId, status: "joining", joinAttempts: attempt };
  const project = await prisma.videoStudioProject.findFirst({ where: claim });
  if (!project) return;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "video-join-"));
  try {
    const scenes = scenesOf(project);
    const settings = settingsOf(project);
    const [jobs, media] = await Promise.all([projectJobs(project.id), ownMedia(project.userId, scenes)]);
    const joinKey = joinKeyOf(project, scenes, jobs);
    if (!joinKey) throw new Error("a scene has nothing to show");

    const inputs: JoinInput[] = [];
    for (const [i, scene] of scenes.entries()) {
      if (scene.plain) { inputs.push({ file: CARD_COLOUR, kind: "plain", seconds: scene.seconds, hasAudio: false }); continue; }
      const own = scene.assetId ? media.get(scene.assetId) : null;
      const key = scene.assetId ? own?.s3Key : parseS3Url(sceneJob(jobs, scene)!.outputUrl!)?.key;
      if (!key) throw new Error(`scene ${i + 1}'s file is missing`);
      const kind = own?.kind === "image" ? "image" : "video";
      const file = path.join(/*turbopackIgnore: true*/ dir, `scene-${i}.${kind === "image" ? "jpg" : "mp4"}`);
      if (kind === "image") await fs.writeFile(file, (await prepareImage(await downloadS3ObjectToBuffer(key))).buffer);
      else await downloadS3ObjectToFile(key, file);
      // An upload can be a playlist dressed as a video, pointing FFmpeg elsewhere.
      if (kind === "video" && own && !(await probeUploadedMedia(file)).safe) throw new Error(`scene ${i + 1}'s clip isn't a plain video file`);
      inputs.push({ file, kind, seconds: scene.seconds, hasAudio: kind === "video" && settings.sound && (await probeVideoStream(file)).hasAudio });
    }

    const made = scenes.filter(isAiScene).map((s) => sceneJob(jobs, s)!);
    const isNews = project.type === "news";
    // A news video is AI-made even with only the user's pictures: its voice is.
    const metadata = made.length || isNews ? provenanceArgs(provenanceText({ clipIds: made.map((j) => j.id), models: [...new Set(made.map((j) => getVideoModel(j.modelId)?.displayName ?? j.modelId)), ...(isNews ? ["AI voice"] : [])], date: new Date() })) : [];
    const output = path.join(dir, "joined.mp4");
    const size = frameSize(settings.aspect, settings.quality);
    const news = isNews ? await newsLayer(project, scenes.map((s) => ({ kind: s.plain ? "plain" as const : s.assetId ? "own" as const : "ai" as const, text: s.prompt })), size, dir) : undefined;
    await runFFmpegArgs(joinArgs(inputs, size, output, metadata, news), 12 * 60_000);
    const seconds = await getMediaDurationSec(output);
    if (Math.abs(seconds - project.targetSeconds) > 0.5) throw new Error(`joined video is ${seconds}s, not ${project.targetSeconds}s`);

    const still = await prisma.videoStudioProject.updateMany({ where: claim, data: { joinClaimedAt: new Date() } });
    if (still.count === 0) return;
    const saved = await saveToolResult({
      userId: project.userId, toolSlug: "video-studio", source: { filePath: output }, mimeType: "video/mp4",
      name: `${project.title.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 60) || "AI video"}.mp4`, durationMs: Math.round(seconds * 1000),
    });
    if (!saved.url) throw new Error("the joined video couldn't be stored");
    await prisma.videoStudioProject.updateMany({ where: claim, data: { status: "done", joinKey, resultUrl: saved.url, resultAssetId: saved.assetId, errorMessage: null } });
  } catch (e) {
    logger.error("video-studio", `joining ${projectId} failed`, e);
    await joinFailed(projectId, attempt);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

let queue: RenderQueue<JoinPayload> | null = null;
/** Created on first use, not at import: importing must not start a worker in tests. */
export function getVideoJoinQueue(): RenderQueue<JoinPayload> {
  return (queue ??= createRenderQueue<JoinPayload>("video-studio-join", joinProject));
}
