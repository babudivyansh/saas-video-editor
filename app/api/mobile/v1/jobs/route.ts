import type { NextRequest } from "next/server";
import { mobileLinkProblem } from "@/lib/mobile/link-hosts";
import { CLIP_LENGTHS, FACECAM_SPEAKER_MODES, startJobRequest } from "@clipiro/shared";
import { POST as webEditorRender } from "@/app/api/editor/render/route";
import { POST as webEditorDub } from "@/app/api/editor/ai/dub/route";
import { POST as webEditorRemoveSubtitles } from "@/app/api/editor/ai/remove-subtitles/route";
import { POST as webAutoClip } from "@/app/api/generate/auto-clip/route";
import { DELETE as webProjectDelete, PATCH as webProjectPatch } from "@/app/api/projects/[id]/route";
import { POST as webImportUrl } from "@/app/api/projects/[id]/import-url/route";
import { POST as webCreateProject } from "@/app/api/projects/route";
import { POST as webBackgroundRemover } from "@/app/api/tools/background-remover/route";
import { POST as webEnhanceSpeech } from "@/app/api/tools/enhance-speech/route";
import { POST as webFaceSwap } from "@/app/api/tools/face-swap/route";
import { POST as webImage } from "@/app/api/tools/image-generator/route";
import { POST as webPhotoEdit } from "@/app/api/tools/photo-edit/route";
import { POST as webSubtitleRemover } from "@/app/api/tools/subtitle-remover/route";
import { POST as webVocalRemover } from "@/app/api/tools/vocal-remover/route";
import { POST as webVoiceChanger } from "@/app/api/tools/voice-changer/route";
import { POST as webVoiceover } from "@/app/api/tools/voiceover/route";
import type { TokenPayload } from "@/lib/auth";
import { appSafeMessage, callWeb, callWebForm, mobileError, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";
import { jobIdFor, webJobKey } from "@/lib/mobile/jobs";
import { resolveVoiceRef } from "@/lib/mobile/voices";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { getPresignedUrl } from "@/utils/s3-upload";
import { FETCH_TIMEOUT } from "@/lib/fetch-timeout";
import { MOBILE_JOB_FEATURE } from "@/lib/feature-maintenance-registry";
import { featureMaintenanceGate } from "@/lib/feature-maintenance";
import { startUtility } from "@/lib/mobile/utilities";

// POST /api/mobile/v1/jobs { type, … } → 202 { jobId }. Starts any long job by
// running the web's own routes (their validation, prices, plan limits,
// charges and rate limits); GET /jobs/:id then reads it from the database.

type Parsed = ReturnType<typeof startJobRequest.parse>;
type Input<T extends Parsed["type"]> = Extract<Parsed, { type: T }>;
type WebResult = { status: number; json: Record<string, unknown> };
type Result = { ok: true; jobId: string } | { ok: false; res: Response };
const fail = (r: WebResult): Result => ({ ok: false, res: webError(r) });

/** A started AI tool job: its durable id is the Generation the web route charged. */
async function toolJob(r: WebResult): Promise<Result> {
  if (r.status >= 400) return fail(r);
  const gen = r.json.generationId;
  if (typeof gen !== "string") return { ok: false, res: mobileError(500, "The job started but can't be tracked. Try again.") };
  if (typeof r.json.jobId === "string") await redis.set(webJobKey(gen), r.json.jobId, "EX", 24 * 60 * 60);
  return { ok: true, jobId: jobIdFor.generation(gen) };
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * The web refuses an unaffordable run with the code as its `error` and the
 * numbers beside it ({ error: "insufficient_minutes", required, balance,
 * overflowCredits }). The app gets a sentence it can show, the code, and the
 * numbers, so it can offer to cover the gap in credits.
 */
function autoClipRefusal(r: WebResult): Response {
  const code = r.json.error;
  if (r.status === 402 && (code === "insufficient_minutes" || code === "insufficient_credits")) {
    const required = num(r.json.required);
    const balance = num(r.json.balance);
    const unit = code === "insufficient_minutes" ? "Clip Minutes" : "AI credits";
    const message =
      required != null && balance != null
        ? `This video needs ${required} ${unit} and you have ${balance}.`
        : `You don't have enough ${unit} for this video.`;
    return mobileError(402, message, { code, required, balance, overflowCredits: num(r.json.overflowCredits) });
  }
  return webError(r);
}

/**
 * An export the web refused, in words and codes the app acts on: a credit
 * shortfall (code + numbers), or a render already running for this edit
 * (code "already_rendering": the app follows that render instead).
 */
function exportRefusal(r: WebResult): Response {
  if (r.status === 402 && r.json.error === "insufficient_credits") {
    const required = num(r.json.required);
    const balance = num(r.json.balance);
    const message = required != null && balance != null ? `Exporting needs ${required} AI credit${required === 1 ? "" : "s"} and you have ${balance}.` : "You don't have enough AI credits to export.";
    return mobileError(402, message, { code: "insufficient_credits", required, balance });
  }
  if (r.status === 409) return mobileError(409, "This video is already exporting.", { code: "already_rendering" });
  // 4K (EDIT-T3): the web puts the code in `error` and the words in `message`.
  if (r.json.error === "quality_locked") return mobileError(403, String(r.json.message ?? "4K export is on Pro and up."), { code: "plan_required", requiredTier: r.json.requiredTier });
  if (r.json.error === "quality_too_long") return mobileError(400, String(r.json.message ?? "That video is too long for 4K."), { code: "quality_too_long" });
  return webError(r);
}

/**
 * QA-T5 replay: an AutoClip start carries the app's idempotency key. The
 * first request with a key claims it; the same key again within the hour
 * answers with that run (or 409 while it's still starting) instead of
 * creating and charging a second one. A refused start frees the key.
 */
const AUTOCLIP_KEY_TTL_SEC = 60 * 60;
const autoClipKey = (userId: string, key: string) => `mobile:autoclip:idem:${userId}:${key}`;

async function startAutoClipOnce(req: NextRequest, auth: TokenPayload, b: Input<"autoclip">): Promise<Result> {
  if (!b.idempotencyKey) return startAutoClip(req, auth, b);
  const key = autoClipKey(auth.userId, b.idempotencyKey);
  if (!(await redis.setNx(key, "pending", AUTOCLIP_KEY_TTL_SEC))) {
    const jobId = await redis.get(key);
    if (jobId && jobId !== "pending") return { ok: true, jobId };
    return { ok: false, res: mobileError(409, "This AutoClip is already starting.", { code: "already_starting" }) };
  }
  const result = await startAutoClip(req, auth, b).catch(async (e: unknown) => {
    await redis.del(key);
    throw e;
  });
  if (result.ok) await redis.set(key, result.jobId, "EX", AUTOCLIP_KEY_TTL_SEC);
  else await redis.del(key);
  return result;
}

/** The web's three AutoClip steps: create the project, attach the source, start the run. */
async function startAutoClip(req: NextRequest, auth: TokenPayload, b: Input<"autoclip">): Promise<Result> {
  // Decision D3: the app can't import YouTube links (the web still can).
  if (b.source.kind === "link") {
    const problem = mobileLinkProblem(b.source.url);
    if (problem) return { ok: false, res: mobileError(422, problem, { code: "link_not_supported" }) };
  }
  let asset: { name: string; url: string } | null = null;
  if (b.source.kind === "asset") {
    asset = await prisma.asset.findFirst({
      where: { id: b.source.assetId, userId: auth.userId, kind: "video", archivedAt: null },
      select: { name: true, url: true },
    });
    if (!asset) return { ok: false, res: mobileError(404, "Video not found in your Assets") };
  }
  const created = await callWeb(webCreateProject, req, { title: b.title ?? asset?.name ?? "New AutoClip", productType: "auto-clip" });
  if (created.status >= 400) return fail(created);
  const projectId = (created.json.project as { id: string }).id;

  const attached =
    b.source.kind === "asset"
      ? await callWeb(webProjectPatch, req, { uploadedVideoUrl: asset!.url }, "PATCH", { id: projectId })
      : await callWeb(webImportUrl, req, { url: b.source.url }, "POST", { id: projectId });
  const s = b.settings;
  const length = CLIP_LENGTHS.find((l) => l.id === s.clipLength) ?? CLIP_LENGTHS[1];
  const started =
    attached.status >= 400
      ? attached
      : await callWeb(webAutoClip, req, {
          projectId,
          minDuration: length.min,
          maxDuration: length.max,
          clipCount: s.clipCount,
          aspectRatio: s.aspectRatio,
          instructions: s.instructions,
          captionTemplateId: s.captionTemplateId,
          smartAutoReframe: s.smartAutoReframe,
          reframingPreset: s.reframingPreset,
          zoomStrength: s.zoomStrength,
          speakerMode: s.speakerMode,
          smoothness: s.smoothness,
          trackingSpeed: s.trackingSpeed,
          removeSilence: s.removeSilence,
          silenceThresholdMs: s.silenceThresholdMs,
          removeFillers: s.removeFillers,
          allowCreditOverflow: b.allowCreditOverflow,
          zoomStyle: s.zoomStyle,
          // Same as the web panel: the box only matters for the gaming layouts,
          // B-roll is the server's call (plan + autoclip_ai switches), and
          // captions are always animated (app/dashboard/create/auto-clip).
          facecamBox: (FACECAM_SPEAKER_MODES as readonly string[]).includes(s.speakerMode) ? s.facecamBox : null,
          aiVideoBroll: s.aiVideoBroll,
          animatedCaptions: true,
        });
  if (started.status >= 400) {
    // No project left behind for a run that never started (an imported video stays in Assets).
    await callWeb(webProjectDelete, req, undefined, "DELETE", { id: projectId }).catch(() => undefined);
    return { ok: false, res: autoClipRefusal(started) };
  }
  return { ok: true, jobId: jobIdFor.run(projectId) };
}

// Far above the audio tools' own length caps, which the web route enforces;
// this only stops a huge file being pulled into memory first.
const MAX_TOOL_INPUT_BYTES = 100 * 1024 * 1024;

type FileTool = Input<"enhance-speech" | "vocal-remover" | "voice-changer" | "background-remover" | "face-swap" | "subtitle-remover">;
type AssetKindName = "audio" | "video" | "image";

/** What each file tool takes from Assets, and the web route and form field it goes to. */
const FILE_TOOLS: Record<FileTool["type"], { route: (req: NextRequest) => Promise<Response>; kinds: AssetKindName[]; noun: string }> = {
  "enhance-speech": { route: webEnhanceSpeech, kinds: ["audio", "video"], noun: "an audio or video file" },
  "vocal-remover": { route: webVocalRemover, kinds: ["audio", "video"], noun: "an audio or video file" },
  "voice-changer": { route: webVoiceChanger, kinds: ["audio"], noun: "an audio file" },
  "background-remover": { route: webBackgroundRemover, kinds: ["image"], noun: "an image" },
  "face-swap": { route: webFaceSwap, kinds: ["image"], noun: "an image" },
  "subtitle-remover": { route: webSubtitleRemover, kinds: ["video"], noun: "a video" },
};

/** One file from the caller's Assets, read for a web tool route (which takes multipart). */
async function readAsset(userId: string, assetId: string, kinds: AssetKindName[], noun: string): Promise<File | Response> {
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, userId, archivedAt: null },
    select: { name: true, s3Key: true, mimeType: true, size: true, kind: true },
  });
  if (!asset) return mobileError(404, "File not found in your Assets");
  if (!kinds.includes(asset.kind as AssetKindName)) return mobileError(400, `This tool needs ${noun}.`, { code: "wrong_kind" });
  if (Number(asset.size) > MAX_TOOL_INPUT_BYTES) return mobileError(413, "That file is too big for this tool on the phone.");
  const file = await fetch(await getPresignedUrl(asset.s3Key), { signal: AbortSignal.timeout(FETCH_TIMEOUT.transfer) });
  if (!file.ok) return mobileError(502, "Couldn't read that file. Try again.");
  return new File([await file.arrayBuffer()], asset.name, { type: asset.mimeType });
}

/**
 * The file tools take multipart uploads: feed them what the app already put
 * in Assets. A plan gate (Face swap, Subtitle remover: Pro and up) comes back
 * as 403 code "plan_required" with the plan it needs.
 */
async function startFileTool(req: NextRequest, auth: TokenPayload, b: FileTool): Promise<Result> {
  const spec = FILE_TOOLS[b.type];
  const form = new FormData();
  const add = async (field: string, assetId: string) => {
    const f = await readAsset(auth.userId, assetId, spec.kinds, spec.noun);
    if (f instanceof Response) return f;
    form.append(field, f);
    return null;
  };
  let refused: Response | null;
  switch (b.type) {
    case "voice-changer":
      refused = await add("audio", b.assetId);
      {
        const voice = await resolveVoiceRef(auth.userId, b.voiceId);
        if (!voice) return { ok: false, res: mobileError(404, "That voice isn’t yours to use.", { code: "voice_not_found" }) };
        form.append("voiceSlug", voice);
      }
      form.append("removeNoise", String(b.removeNoise));
      form.append("speed", String(b.speed));
      break;
    case "face-swap":
      refused = (await add("characterImage", b.faceAssetId)) ?? (await add("targetImage", b.targetAssetId));
      form.append("consent", "1");
      break;
    case "subtitle-remover":
      refused = await add("video", b.assetId);
      break;
    default:
      refused = await add("file", b.assetId);
  }
  if (refused) return { ok: false, res: refused };
  if (b.idempotencyKey) form.append("idempotencyKey", b.idempotencyKey);
  const r = await callWebForm(spec.route, req, form);
  if (r.status === 403 && typeof r.json.requiredTier === "string") {
    return { ok: false, res: mobileError(403, String(r.json.error ?? "This tool needs a higher plan."), { code: "plan_required", requiredTier: r.json.requiredTier }) };
  }
  return await toolJob(r);
}

/** The editor's clip tools (EDIT-T2): the web editor's own AI routes, tracked as edt_<generation>. */
async function startEditorAi(req: NextRequest, b: Input<"editor-ai">): Promise<Result> {
  if (b.tool === "dub" && !b.targetLang) return { ok: false, res: mobileError(400, "Pick a language to dub into.") };
  const route = b.tool === "dub" ? webEditorDub : webEditorRemoveSubtitles;
  const r = await callWeb(route, req, {
    assetId: b.assetId,
    srcIn: b.srcIn,
    duration: b.duration,
    speed: b.speed,
    ...(b.tool === "dub" ? { targetLang: b.targetLang } : {}),
    idempotencyKey: b.idempotencyKey,
  });
  if (r.status === 402) {
    const required = num(r.json.required);
    return { ok: false, res: mobileError(402, required != null ? `This needs ${required} AI credits.` : "You don't have enough AI credits.", { code: "insufficient_credits", required }) };
  }
  if (r.status === 403 && typeof r.json.requiredTier === "string") {
    return { ok: false, res: mobileError(403, String(r.json.error ?? "This tool needs a higher plan."), { code: "plan_required", requiredTier: r.json.requiredTier }) };
  }
  // A replayed key: the first job, which the app follows.
  if (r.status === 409 && r.json.code === "duplicate_request" && typeof r.json.jobId === "string") return { ok: true, jobId: jobIdFor.editorAi(r.json.jobId) };
  if (r.status >= 400) return fail(r);
  return typeof r.json.jobId === "string" ? { ok: true, jobId: jobIdFor.editorAi(r.json.jobId) } : { ok: false, res: mobileError(500, "The job started but can't be tracked. Try again.") };
}

export const POST = withMobileAuth(async (req: NextRequest, auth) => {
  const body = await parseBody(req, startJobRequest);
  if (!body.ok) return body.res;
  const b = body.data;
  // Per-feature maintenance: the tool is in the body, so the proxy can't see
  // it — gate here, before any web route (and its charge) runs.
  const feature = MOBILE_JOB_FEATURE[b.type];
  if (feature) {
    const refused = await featureMaintenanceGate(req, feature);
    if (refused) return refused;
  }
  let result: Result;
  switch (b.type) {
    case "autoclip":
      result = await startAutoClipOnce(req, auth, b);
      break;
    case "export": {
      const r = await callWeb(webEditorRender, req, { projectId: b.projectId, ...(b.quality ? { quality: b.quality } : {}) });
      result = r.status >= 400 ? { ok: false, res: exportRefusal(r) } : { ok: true, jobId: jobIdFor.export(b.projectId) };
      break;
    }
    case "ai-image":
      result = await toolJob(await callWeb(webImage, req, { prompt: b.prompt, model: b.modelId, ratio: b.ratio, ...(b.variations ? { variations: b.variations } : {}), idempotencyKey: b.idempotencyKey }));
      break;
    case "voiceover": {
      // A cloned voice ("clone:<id>") becomes the owner's ElevenLabs id here; the web route takes raw ids.
      const voice = await resolveVoiceRef(auth.userId, b.voiceId);
      if (!voice) {
        result = { ok: false, res: mobileError(404, "That voice isn’t yours to use.", { code: "voice_not_found" }) };
        break;
      }
      result = await toolJob(await callWeb(webVoiceover, req, { text: b.text, voiceId: voice, title: b.title, language: b.language, quality: b.quality, idempotencyKey: b.idempotencyKey }));
      break;
    }
    case "editor-ai":
      result = await startEditorAi(req, b);
      break;
    case "utility": {
      // A free tool's own maintenance switch, as the web route's path would have.
      const refused = await featureMaintenanceGate(req, b.tool);
      if (refused) return refused;
      const r = await startUtility(req, auth.userId, { tool: b.tool, assetId: b.assetId, quality: b.quality, resolution: b.resolution, mode: b.mode, idempotencyKey: b.idempotencyKey });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      if (r.status === 409 && j.code === "duplicate_request" && typeof j.jobId === "string") result = { ok: true, jobId: jobIdFor.editorAi(j.jobId) };
      else if (r.status >= 400) result = { ok: false, res: r.status === 429 ? mobileError(429, appSafeMessage(String(j.error ?? "That's today's free uses.")), { code: "fair_use" }) : webError({ status: r.status, json: j }) };
      else result = typeof j.jobId === "string" ? { ok: true, jobId: jobIdFor.editorAi(j.jobId) } : { ok: false, res: mobileError(500, "The job started but can't be tracked. Try again.") };
      break;
    }
    case "photo-edit": {
      // The web's own checks: plan per action, the Free daily cap, the prompt policy.
      if (b.action === "edit" && !b.prompt) {
        result = { ok: false, res: mobileError(400, "Describe the change you want.") };
        break;
      }
      const r = await callWeb(webPhotoEdit, req, {
        action: b.action,
        assetId: b.assetId,
        ...(b.action === "edit" ? { prompt: b.prompt, model: "auto" } : {}),
        ...(b.action === "expand" ? { ratio: b.ratio ?? "1:1" } : {}),
        ...(b.action === "upscale" ? { upscaleFactor: b.upscaleFactor ?? 2 } : {}),
        variations: 1,
        idempotencyKey: b.idempotencyKey,
      });
      if (r.status === 403 && typeof r.json.requiredTier === "string") {
        result = { ok: false, res: mobileError(403, String(r.json.error ?? "This needs a higher plan."), { code: "plan_required", requiredTier: r.json.requiredTier }) };
      } else result = await toolJob(r);
      break;
    }
    case "enhance-speech":
    case "vocal-remover":
    case "voice-changer":
    case "background-remover":
    case "face-swap":
    case "subtitle-remover":
      result = await startFileTool(req, auth, b);
      break;
  }
  return result.ok ? mobileJson({ jobId: result.jobId }, 202) : result.res;
});
