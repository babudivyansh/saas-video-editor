import type { NextRequest } from "next/server";
import type { JobType } from "@clipiro/shared";
import { DELETE as webBackgroundRemover } from "@/app/api/tools/background-remover/route";
import { DELETE as webEnhanceSpeech } from "@/app/api/tools/enhance-speech/route";
import { DELETE as webFaceSwap } from "@/app/api/tools/face-swap/route";
import { DELETE as webImage } from "@/app/api/tools/image-generator/route";
import { DELETE as webPhotoEdit } from "@/app/api/tools/photo-edit/route";
import { DELETE as webSubtitleRemover } from "@/app/api/tools/subtitle-remover/route";
import { DELETE as webVocalRemover } from "@/app/api/tools/vocal-remover/route";
import { DELETE as webVoiceChanger } from "@/app/api/tools/voice-changer/route";
import { DELETE as webVoiceover } from "@/app/api/tools/voiceover/route";
import { callWeb, mobileError, mobileJson, withMobileAuth } from "@/lib/mobile/http";
import { parseJobId, readJob, webJobKey } from "@/lib/mobile/jobs";
import { redis } from "@/lib/redis";

type Ctx = { params: Promise<{ id: string }> };
type WebCancel = (req: NextRequest) => Promise<Response>;

const CANCEL: Partial<Record<JobType, WebCancel>> = {
  "ai-image": webImage,
  voiceover: webVoiceover,
  "enhance-speech": webEnhanceSpeech,
  "vocal-remover": webVocalRemover,
  "voice-changer": webVoiceChanger,
  "background-remover": webBackgroundRemover,
  "face-swap": webFaceSwap,
  "subtitle-remover": webSubtitleRemover,
  "photo-edit": webPhotoEdit,
};

// POST /api/mobile/v1/jobs/:id/cancel → { ok } (JOB-T1). Stops an AI tool job
// that hasn't finished, through the web route's own cancel (which refunds at
// once). AutoClip runs and exports can't be cancelled (the web has no cancel
// for them): 409 not_cancellable. A job that already finished: 409 finished.
export const POST = withMobileAuth(async (req: NextRequest, auth, { params }: Ctx) => {
  const id = (await params).id;
  const job = await readJob(auth.userId, id, { statusesV2: true });
  if (!job) return mobileError(404, "Job not found");
  const ref = parseJobId(id);
  const cancel = ref?.kind === "gen" ? CANCEL[job.type] : undefined;
  if (!ref || !cancel) return mobileError(409, "This can't be cancelled.", { code: "not_cancellable" });
  if (job.status !== "queued" && job.status !== "running") return mobileError(409, "This has already finished.", { code: "finished" });

  const webJobId = await redis.get(webJobKey(ref.id));
  if (!webJobId) return mobileError(409, "Too late to cancel. It’ll finish or be refunded on its own.", { code: "finished" });
  const r = await callWeb(cancel as never, req, undefined, "DELETE", undefined, { jobId: webJobId });
  if (r.status === 404 || r.status === 409) return mobileError(409, String(r.json.error ?? "This has already finished."), { code: "finished" });
  if (r.status >= 400) return mobileError(r.status, String(r.json.error ?? "Couldn’t cancel. Try again."));
  await redis.del(webJobKey(ref.id));
  return mobileJson({ ok: true as const });
});
