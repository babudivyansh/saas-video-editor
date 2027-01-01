// The clip lifecycle against a REAL database: the guarantees (charge once,
// refund once, one worker, one slot) are compare-and-sets and locks, which a
// mocked prisma can't test. The provider, queue and storage are stubbed. Skips
// when no database is reachable.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "crypto";
import type { FalCheck } from "@/lib/fal";

const cache = new Map<string, string>();
vi.mock("@/lib/redis", () => ({ redis: { get: async (k: string) => cache.get(k) ?? null, set: async (k: string, v: string) => { cache.set(k, v); }, del: async (k: string) => { cache.delete(k); }, setNx: async (k: string, v: string) => { if (cache.has(k)) return false; cache.set(k, v); return true; } } }));
const alertStaff = vi.fn(async () => true);
vi.mock("@/lib/admin/staff-alerts", () => ({ alertStaff }));
const notify = vi.fn(async () => {});
vi.mock("@/lib/notify", () => ({ notify }));
const scan = { flagged: false, labels: [] as object[], down: false };
vi.mock("@/lib/video-studio/scan", () => ({ scanVideo: async () => { if (scan.down) throw new Error("scanner down"); return scan; } }));
const labelVideo = vi.fn(async () => {});
vi.mock("@/lib/video-studio/label", () => ({ labelVideo, lastFrame: async () => {} }));
vi.mock("@/lib/asset-thumbnail", () => ({ generateVideoThumbnail: async () => null }));
vi.mock("@/lib/credit-events", () => ({ firePostCreditSpendEmails: vi.fn(async () => {}), fireZeroCreditsEmail: vi.fn(async () => {}) }));
let tier = "pro";
vi.mock("@/lib/auth", () => ({ getUserTier: async () => tier }));
let check: FalCheck = { state: "running" };
const falSubmit = vi.fn();
const falCancel = vi.fn(async () => {});
vi.mock("@/lib/fal", async (orig) => ({ ...(await orig<typeof import("@/lib/fal")>()), falSubmit: (...a: unknown[]) => falSubmit(...a), falCancel: () => falCancel(), falCheck: async () => check, falUpload: async () => "https://fal/x.jpg" }));
const enqueue = vi.fn(async () => {});
vi.mock("@/lib/render-queue", () => ({ createRenderQueue: () => ({ enqueue, driver: "in-process" }) }));
vi.mock("@/lib/editor/ai-jobs", () => ({ downloadFalResult: vi.fn(async () => {}) }));
vi.mock("@/utils/ffmpeg-render", () => ({ getMediaDurationSec: async () => 5, getMediaDimensions: async () => ({ w: 720, h: 1280 }) }));
const saveToolResult = vi.fn(async () => ({ url: "https://b.s3.amazonaws.com/tool-results/u/a.mp4" as string | null, assetId: null }));
vi.mock("@/lib/tool-results", () => ({ saveToolResult: (...a: unknown[]) => (saveToolResult as (...x: unknown[]) => unknown)(...a) }));
vi.mock("@/utils/s3-upload", () => ({ downloadS3ObjectToBuffer: async () => Buffer.alloc(1), uploadFileToS3: async () => "" }));

const { prisma } = await import("@/lib/prisma");
const jobs = await import("./jobs");
const { finishVideoJob } = await import("./finish");

const RUN = randomUUID().slice(0, 8);
let userId = "";
let dbUp = true;
const START = 1000;
const draft = (credits = 6) => ({ kind: "text" as const, seconds: 5, credits, costUsd: 0.15, settings: { modelId: "grok-imagine-1.5-lite", prompt: "A cat surfing", seconds: 5, quality: "720p" as const, aspect: "9:16" as const, sound: true, startAssetId: null, endAssetId: null } });
const balance = async () => (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).credits;
const row = (id: string) => prisma.videoJob.findUniqueOrThrow({ where: { id } });
const make = async (n = 1, key = randomUUID()) => { const r = await jobs.createClips(userId, key, Array.from({ length: n }, () => draft())); if (!r.ok) throw new Error(r.reason); return r.jobs; };
const setCap = (usd: number) => prisma.config.upsert({ where: { key: "video_studio" }, update: { value: JSON.stringify({ stage: "all", dailyCapUsd: usd }) }, create: { key: "video_studio", value: JSON.stringify({ stage: "all", dailyCapUsd: usd }) } });

let savedConfig: string | null = null;
beforeAll(async () => {
  try {
    savedConfig = (await prisma.config.findUnique({ where: { key: "video_studio" } }))?.value ?? null;
    userId = (await prisma.user.create({ data: { email: `vs-${RUN}@test.invalid`, passwordHash: "x", credits: START, purchasedCredits: START } })).id;
  } catch { dbUp = false; }
});
beforeEach(async () => {
  if (!dbUp) return;
  vi.clearAllMocks(); cache.clear(); Object.assign(scan, { flagged: false, labels: [], down: false }); tier = "pro"; check = { state: "running" };
  falSubmit.mockImplementation(async (endpoint: string) => ({ endpoint, requestId: randomUUID(), statusUrl: "s", responseUrl: "r", cancelUrl: "c" }));
  saveToolResult.mockResolvedValue({ url: "https://b.s3.amazonaws.com/tool-results/u/a.mp4", assetId: null });
  await prisma.videoJob.deleteMany({ where: { userId } });
  await prisma.user.update({ where: { id: userId }, data: { credits: START, purchasedCredits: START, bonusCredits: 0, subscriptionCredits: 0 } });
  await setCap(100_000);
});
afterAll(async () => {
  if (!dbUp) return;
  await prisma.user.delete({ where: { id: userId } });
  if (savedConfig === null) await prisma.config.deleteMany({ where: { key: "video_studio" } });
  else await prisma.config.update({ where: { key: "video_studio" }, data: { value: savedConfig } });
});
const db = (name: string, fn: () => Promise<void>) => it(name, async (ctx) => { if (!dbUp) return ctx.skip(); await fn(); });

describe("creating clips", () => {
  db("charges each clip and queues it", async () => {
    const made = await make(3);
    expect(made.map((j) => j.status)).toEqual(["queued", "queued", "queued"]);
    expect(await balance()).toBe(START - 18);
  });
  db("charges once for a double click, even at the same moment", async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([jobs.createClips(userId, key, [draft()]), jobs.createClips(userId, key, [draft()])]);
    const again = await jobs.createClips(userId, key, [draft()]);
    expect([a.ok, b.ok, again.ok && again.replay]).toEqual([true, true, true]);
    expect(await prisma.videoJob.count({ where: { userId } })).toBe(1);
    expect(await balance()).toBe(START - 6);
  });
  db("starts none and charges nothing when credits don't cover them all", async () => {
    await prisma.user.update({ where: { id: userId }, data: { credits: 13, purchasedCredits: 13 } });
    const r = await jobs.createClips(userId, randomUUID(), [draft(), draft(), draft()]);
    expect(r).toMatchObject({ ok: false, reason: "insufficient_credits", needed: 18 });
    expect(await balance()).toBe(13);
    expect(await prisma.videoJob.count({ where: { userId, status: { in: jobs.ACTIVE_STATUSES } } })).toBe(0);
  });
  db("stops at the site's daily limit, also for two requests at once", async () => {
    await setCap((await jobs.spentTodayUsd()) + 0.2);
    const results = await Promise.all([jobs.createClips(userId, randomUUID(), [draft()]), jobs.createClips(userId, randomUUID(), [draft()])]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ reason: "daily_limit" });
    expect(await balance()).toBe(START - 6);
  });
});

describe("running clips", () => {
  db("starts only as many as the plan allows, across two starters", async () => {
    tier = "creator";
    await make(4);
    await Promise.all([jobs.startQueued(userId), jobs.startQueued(userId)]);
    expect(falSubmit).toHaveBeenCalledTimes(2);
    expect(await prisma.videoJob.count({ where: { userId, status: "queued" } })).toBe(2);
  });
  db("refunds a clip the provider won't accept", async () => {
    falSubmit.mockRejectedValue(new Error("fal.ai submit error 500"));
    const [j] = await make();
    await jobs.startQueued(userId);
    expect(await row(j.id)).toMatchObject({ status: "failed", errorMessage: jobs.FAILED_MESSAGE });
    expect(await balance()).toBe(START);
  });
  db("saves a finished clip once, whoever notices first", async () => {
    const [j] = await make();
    await jobs.startQueued(userId);
    check = { state: "done", result: { video: { url: "https://v3.fal.media/a.mp4" }, draft_id: "d1", draft_expires_at: Date.now() + 1000 } };
    const submitted = await row(j.id);
    await Promise.all([jobs.advance(submitted), jobs.advance(submitted), jobs.advance(submitted)]);
    expect(enqueue).toHaveBeenCalledTimes(1);
    const payload = { projectId: j.id, jobId: j.id, attempt: 1 };
    await finishVideoJob(payload);
    await finishVideoJob(payload);
    expect(saveToolResult).toHaveBeenCalledTimes(1);
    expect(await row(j.id)).toMatchObject({ status: "done", draftId: "d1", inLibrary: false, resultUrl: null });
    expect((await prisma.generation.findUniqueOrThrow({ where: { id: submitted.generationId! } })).status).toBe("completed");
    expect(await balance()).toBe(START - 6);
  });
  db("explains a refused prompt and keeps waiting through an outage", async () => {
    const [j] = await make();
    await jobs.startQueued(userId);
    check = { state: "unknown", error: "502", status: 502 };
    await jobs.advance(await row(j.id));
    expect((await row(j.id)).status).toBe("submitted");
    check = { state: "failed", error: "content policy", status: 422 };
    await jobs.advance(await row(j.id));
    expect((await row(j.id)).errorMessage).toContain("refused");
    expect(await balance()).toBe(START);
  });
  db("gives up after 30 minutes, stops the provider and refunds", async () => {
    const [j] = await make();
    await jobs.startQueued(userId);
    await jobs.advance(await row(j.id), Date.now() + jobs.PROVIDER_TIMEOUT_MS + 60_000);
    expect(falCancel).toHaveBeenCalledTimes(1);
    expect((await row(j.id)).status).toBe("failed");
    expect(await balance()).toBe(START);
  });
});

describe("recovery", () => {
  const ago = (min: number) => new Date(Date.now() - min * 60_000);
  db("refunds a clip whose process died while paying or sending it", async () => {
    const [a, b] = await make(2);
    await prisma.videoJob.update({ where: { id: a.id }, data: { status: "reserved", generationId: null, createdAt: ago(6) } });
    await prisma.videoJob.update({ where: { id: b.id }, data: { status: "submitting", claimedAt: ago(6) } });
    await jobs.sweepVideoJobs();
    expect([(await row(a.id)).status, (await row(b.id)).status]).toEqual(["failed", "failed"]);
    expect(await balance()).toBe(START);
    expect(falSubmit).not.toHaveBeenCalled();
  });
  db("finishes an interrupted refund, once", async () => {
    const [j] = await make();
    await prisma.videoJob.update({ where: { id: j.id }, data: { status: "failed" } });
    await jobs.sweepVideoJobs();
    await jobs.sweepVideoJobs();
    expect(await balance()).toBe(START);
  });
  db("hands a stalled save to another worker, and the first can't finish it too", async () => {
    const [j] = await make();
    await prisma.videoJob.update({ where: { id: j.id }, data: { status: "saving", resultUrl: "https://v3.fal.media/a.mp4", attempts: 1, claimedAt: ago(11) } });
    await jobs.sweepVideoJobs();
    expect(enqueue).toHaveBeenCalledTimes(1);
    await finishVideoJob({ projectId: j.id, jobId: j.id, attempt: 1 });
    expect((await row(j.id)).status).toBe("saving");
    await finishVideoJob({ projectId: j.id, jobId: j.id, attempt: 2 });
    expect((await row(j.id)).status).toBe("done");
  });
  db("refunds after three failed saves", async () => {
    const [j] = await make();
    await prisma.videoJob.update({ where: { id: j.id }, data: { status: "saving", resultUrl: "x", attempts: 3, claimedAt: ago(11) } });
    await jobs.sweepVideoJobs();
    expect((await row(j.id)).status).toBe("failed");
    expect(await balance()).toBe(START);
  });
});

describe("cancelling", () => {
  db("refunds a waiting clip once, for its owner only", async () => {
    const [j] = await make();
    expect(await jobs.cancelClip("someone-else", j.id)).toEqual({ ok: false, reason: "not_found" });
    const results = await Promise.all([jobs.cancelClip(userId, j.id), jobs.cancelClip(userId, j.id)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await balance()).toBe(START);
  });
  db("allows five running clips a day, but always a waiting one", async () => {
    for (let i = 0; i <= jobs.STARTED_CANCELS_PER_DAY; i++) {
      const [j] = await make();
      await jobs.startQueued(userId);
      const r = await jobs.cancelClip(userId, j.id);
      expect(r.ok).toBe(i < jobs.STARTED_CANCELS_PER_DAY);
      if (r.ok) continue;
      check = { state: "waiting" };
      expect((await jobs.cancelClip(userId, j.id)).ok).toBe(true);
    }
    expect(await balance()).toBe(START);
  });
  db("won't cancel a clip that is already finished on the provider", async () => {
    const [j] = await make();
    await jobs.startQueued(userId);
    check = { state: "done", result: {} };
    expect(await jobs.cancelClip(userId, j.id)).toEqual({ ok: false, reason: "too_late" });
  });
});

describe("checks on a finished clip", () => {
  const finished = async () => {
    const [job] = await make();
    await jobs.startQueued(userId);
    check = { state: "done", result: { video: { url: "https://v3.fal.media/files/x.mp4" } } };
    await jobs.advance(await row(job.id));
    return row(job.id);
  };
  const save = (j: { id: string; attempts: number }) => finishVideoJob({ projectId: j.id, jobId: j.id, attempt: j.attempts });

  db("labels it, and tells someone who has left the page", async () => {
    const job = await finished();
    await save(job);
    expect(labelVideo).toHaveBeenCalledTimes(1);
    expect(await row(job.id)).toMatchObject({ status: "done", lastFrameKey: expect.stringContaining(job.id), resultUrl: null });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: "video_studio_ready" }));
  });
  db("says nothing to someone watching", async () => {
    const { markWatching } = await import("./notify");
    const job = await finished();
    await markWatching(userId);
    await save(job);
    expect(notify).not.toHaveBeenCalled();
  });
  db("withholds and refunds a flagged clip, and never shows it", async () => {
    scan.flagged = true;
    const job = await finished();
    await save(job);
    const ended = await row(job.id);
    expect(ended).toMatchObject({ status: "withheld", outputUrl: null, resultUrl: null });
    expect(await balance()).toBe(START);
    expect(saveToolResult).toHaveBeenCalledWith(expect.objectContaining({ verdict: expect.objectContaining({ flagged: true }) }));
    const { clipView } = await import("./view");
    expect(await clipView(ended)).toMatchObject({ stage: "withheld", url: null, assetId: null });
    await prisma.auditLog.deleteMany({ where: { adminId: userId } });
  });
  db("shows nothing unchecked while the scanner is down", async () => {
    scan.down = true;
    const job = await finished();
    await expect(save(job)).rejects.toThrow("scanner down");
    expect(saveToolResult).not.toHaveBeenCalled();
    expect((await row(job.id)).status).toBe("saving");
  });
});

describe("the provider's balance", () => {
  db("pauses new clips, refunds this one and tells staff when it's empty", async () => {
    falSubmit.mockRejectedValue(new Error('fal.ai submit error 403: {"detail":"User is locked. Reason: Exhausted balance."}'));
    const [job] = await make();
    await jobs.startQueued(userId);
    expect((await row(job.id)).status).toBe("failed");
    expect(await balance()).toBe(START);
    const { getVideoStudioConfig, isPaused } = await import("./rollout");
    expect(isPaused(await getVideoStudioConfig())).toBe(true);
    expect(alertStaff).toHaveBeenCalledWith(expect.stringContaining("balance"), expect.anything());
  });
});

describe("scenes of a long video", () => {
  const settings = { idea: "A bakery", way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: true, chain: true };
  const setup = async (n = 2) => {
    const project = await prisma.videoStudioProject.create({ data: { userId, title: "Bakery", targetSeconds: 30, settings, scenes: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, seconds: 5, prompt: "x", assetId: null })) } });
    const drafts = Array.from({ length: n }, (_, i) => ({ ...draft(), projectId: project.id, sceneId: `s${i}`, waitFor: i ? { position: i - 1 } : undefined }));
    const r = await jobs.createClips(userId, randomUUID(), drafts);
    if (!r.ok) throw new Error(r.reason);
    return { project, drafts, made: r.jobs };
  };
  const finishOne = async (id: string) => {
    check = { state: "done", result: { video: { url: "https://v3.fal.media/files/x.mp4" } } };
    await jobs.advance(await row(id));
    await finishVideoJob({ projectId: id, jobId: id, attempt: 1 });
    check = { state: "running" };
  };
  const flush = () => new Promise((r) => setTimeout(r, 150));

  db("makes matched scenes in order, each from the last picture of the one before", async () => {
    const { made: [a, b] } = await setup();
    await jobs.startQueued(userId);
    expect([(await row(a.id)).status, (await row(b.id)).status]).toEqual(["submitted", "queued"]);
    await finishOne(a.id);
    expect((await row(b.id)).status).toBe("submitted");
    expect(falSubmit.mock.calls.at(-1)![1]).toMatchObject({ image_url: "https://fal/x.jpg" });
  });
  db("tries a failed scene once more for free, then refunds only that one", async () => {
    const { made: [a, b] } = await setup();
    await jobs.startQueued(userId);
    check = { state: "failed", error: "boom" };
    await jobs.advance(await row(a.id));
    await flush();
    expect(await row(a.id)).toMatchObject({ status: "submitted", retriedAt: expect.any(Date), estimatedCostUsd: 0.3 });
    expect(await balance()).toBe(START - 12);
    await jobs.advance(await row(a.id));
    check = { state: "running" };
    await flush();
    expect((await row(a.id)).status).toBe("failed");
    expect(await balance()).toBe(START - 6);
    // The next one still goes ahead, from its words alone.
    await jobs.startQueued(userId);
    expect((await row(b.id)).status).toBe("submitted");
    expect(falSubmit.mock.calls.at(-1)![1]).not.toHaveProperty("image_url");
  });
  db("doesn't repeat what the provider refused", async () => {
    const { made: [a] } = await setup(1);
    await jobs.startQueued(userId);
    check = { state: "failed", error: "policy", status: 422 };
    await jobs.advance(await row(a.id));
    expect((await row(a.id)).status).toBe("failed");
  });
  db("won't make the same scene twice at once", async () => {
    const { drafts } = await setup(1);
    expect(await jobs.createClips(userId, randomUUID(), drafts)).toEqual({ ok: false, reason: "scene_busy" });
    expect(await balance()).toBe(START - 6);
  });
  db("is joined once, recovers a lost join, and says when a scene has changed", async () => {
    const { startJoin, sweepJoins, projectView } = await import("./projects");
    const { project, made } = await setup();
    await jobs.startQueued(userId);
    for (const j of made) await finishOne(j.id);
    const read = () => prisma.videoStudioProject.findUniqueOrThrow({ where: { id: project.id } });
    await prisma.videoJob.updateMany({ where: { projectId: project.id }, data: { inLibrary: false } });
    expect((await projectView(await read())).stage).toBe("ready");
    expect((await Promise.all([startJoin(project), startJoin(project)])).filter(Boolean)).toHaveLength(1);
    await prisma.videoStudioProject.update({ where: { id: project.id }, data: { joinClaimedAt: new Date(Date.now() - 20 * 60_000) } });
    await sweepJoins();
    expect(await read()).toMatchObject({ status: "joining", joinAttempts: 2 });
    await prisma.videoStudioProject.update({ where: { id: project.id }, data: { joinAttempts: 3, joinClaimedAt: new Date(Date.now() - 20 * 60_000) } });
    await sweepJoins();
    expect((await projectView(await read())).stage).toBe("failed");
    const { joinKeyOf, projectJobs, scenesOf } = await import("./projects");
    const joinKey = joinKeyOf(project, scenesOf(project), await projectJobs(project.id));
    await prisma.videoStudioProject.update({ where: { id: project.id }, data: { status: "done", resultUrl: "https://b.s3.amazonaws.com/j.mp4", joinKey } });
    expect(await projectView(await read())).toMatchObject({ stage: "done", outdated: false });
    await prisma.videoStudioProject.update({ where: { id: project.id }, data: { scenes: [...scenesOf(project)].reverse() as never } });
    expect(await projectView(await read())).toMatchObject({ stage: "ready", outdated: true });
  });
});
