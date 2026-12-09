import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { autoClipCreateSchema } from "@/lib/autoclip-create-input";

// POST /jobs runs the web's own routes; those are stand-ins here. What's
// tested: the AutoClip three-step hand-off and its clean-up, the settings
// translation, tool jobs tracked by their Generation, and the audio tools
// fed the user's own asset.

const web = {
  createProject: vi.fn(),
  patchProject: vi.fn(),
  deleteProject: vi.fn(async () => NextResponse.json({ success: true })),
  importUrl: vi.fn(),
  autoClip: vi.fn(),
  render: vi.fn(),
  image: vi.fn(),
  voiceover: vi.fn(),
  enhance: vi.fn(),
  vocal: vi.fn(),
  voiceChanger: vi.fn(),
  bgRemover: vi.fn(),
  faceSwap: vi.fn(),
  subtitles: vi.fn(),
  photoEdit: vi.fn(),
};
vi.mock("@/app/api/projects/route", () => ({ POST: web.createProject }));
vi.mock("@/app/api/projects/[id]/route", () => ({ PATCH: web.patchProject, DELETE: web.deleteProject }));
vi.mock("@/app/api/projects/[id]/import-url/route", () => ({ POST: web.importUrl }));
vi.mock("@/app/api/generate/auto-clip/route", () => ({ POST: web.autoClip }));
vi.mock("@/app/api/editor/render/route", () => ({ POST: web.render }));
const editorDub = vi.fn();
const editorSubs = vi.fn();
vi.mock("@/app/api/editor/ai/dub/route", () => ({ POST: editorDub }));
vi.mock("@/app/api/editor/ai/remove-subtitles/route", () => ({ POST: editorSubs }));
vi.mock("@/app/api/tools/image-generator/route", () => ({ POST: web.image }));
vi.mock("@/app/api/tools/photo-edit/route", () => ({ POST: web.photoEdit }));
const startUtility = vi.fn();
vi.mock("@/lib/mobile/utilities", () => ({ startUtility }));
vi.mock("@/app/api/tools/voiceover/route", () => ({ POST: web.voiceover }));
vi.mock("@/app/api/tools/enhance-speech/route", () => ({ POST: web.enhance }));
vi.mock("@/app/api/tools/vocal-remover/route", () => ({ POST: web.vocal }));
vi.mock("@/app/api/tools/voice-changer/route", () => ({ POST: web.voiceChanger }));
vi.mock("@/app/api/tools/background-remover/route", () => ({ POST: web.bgRemover }));
vi.mock("@/app/api/tools/face-swap/route", () => ({ POST: web.faceSwap }));
vi.mock("@/app/api/tools/subtitle-remover/route", () => ({ POST: web.subtitles }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));
const assetFindFirst = vi.fn();
const cloneFindFirst = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { asset: { findFirst: assetFindFirst }, clonedVoice: { findFirst: cloneFindFirst } } }));
vi.mock("@/utils/s3-upload", () => ({ getPresignedUrl: vi.fn(async () => "https://s3/signed") }));
const store = new Map<string, string>();
vi.mock("@/lib/redis", () => ({
  redis: {
    setNx: vi.fn(async (k: string, v: string) => (store.has(k) ? false : (store.set(k, v), true))),
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
    del: vi.fn(async (k: string) => void store.delete(k)),
  },
}));
vi.mock("@/lib/signed-media", () => ({ resignMediaUrl: vi.fn() }));
// Per-feature maintenance: the features listed here are switched off.
const inMaintenance = new Set<string>();
vi.mock("@/lib/feature-maintenance", async () => {
  const { NextResponse } = await import("next/server");
  return {
    featureMaintenanceGate: vi.fn(async (_req: unknown, feature: string) =>
      inMaintenance.has(feature)
        ? NextResponse.json({ error: "Under maintenance. Please check after some time.", maintenance: true, feature }, { status: 503 })
        : null,
    ),
  };
});

const { POST } = await import("./route");

const req = (body: unknown) =>
  new NextRequest("http://localhost/api/mobile/v1/jobs", { method: "POST", headers: { authorization: "Bearer acc", "content-type": "application/json" }, body: JSON.stringify(body) });
const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const sent = async (m: ReturnType<typeof vi.fn>) => (m.mock.calls[0]![0] as NextRequest).json();
const settings = { clipLength: "short", clipCount: 6, aspectRatio: "9:16", captionTemplateId: null };

beforeEach(() => {
  vi.clearAllMocks();
  inMaintenance.clear();
  store.clear();
  web.createProject.mockResolvedValue(json({ project: { id: "p1" } }, 201));
  web.patchProject.mockResolvedValue(json({ project: {} }));
  web.importUrl.mockResolvedValue(json({ ok: true }));
  web.autoClip.mockResolvedValue(json({ status: "queued" }));
});

describe("autoclip", () => {
  it("creates the project, attaches the asset and starts the run with the app's settings", async () => {
    assetFindFirst.mockResolvedValue({ name: "Ep42-master.mp4", url: "https://b.s3.amazonaws.com/uploads/u1/ep42.mp4" });
    const res = await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings }));
    expect([res.status, await res.json()]).toEqual([202, { jobId: "run_p1" }]);
    expect(await sent(web.createProject)).toEqual({ title: "Ep42-master.mp4", productType: "auto-clip" });
    expect(await sent(web.patchProject)).toEqual({ uploadedVideoUrl: "https://b.s3.amazonaws.com/uploads/u1/ep42.mp4" });
    expect(await sent(web.autoClip)).toMatchObject({ projectId: "p1", minDuration: 5, maxDuration: 30, clipCount: 6, captionTemplateId: null, reframingPreset: "balanced", allowCreditOverflow: false });
    expect(assetFindFirst.mock.calls[0]![0].where).toMatchObject({ id: "a1", userId: "u1", kind: "video", archivedAt: null });
  });

  it("sends a body the web's own AutoClip schema accepts, with the Sprint 2 options", async () => {
    assetFindFirst.mockResolvedValue({ name: "Stream.mp4", url: "https://b.s3.amazonaws.com/uploads/u1/s.mp4" });
    const box = { x: 0.7, y: 0.05, w: 0.25, h: 0.25 };
    const full = { ...settings, aspectRatio: "4:5", zoomStyle: "smooth", aiVideoBroll: true, speakerMode: "gaming", facecamBox: box };
    expect((await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings: full }))).status).toBe(202);
    const body = await sent(web.autoClip);
    const parsed = autoClipCreateSchema.parse(body);
    expect(parsed).toMatchObject({ aspectRatio: "4:5", zoomStyle: "smooth", aiVideoBroll: true, animatedCaptions: true });
    expect(body).toMatchObject({ speakerMode: "gaming", facecamBox: box });
  });

  it("drops the facecam box when the layout doesn't use one", async () => {
    assetFindFirst.mockResolvedValue({ name: "Talk.mp4", url: "https://b.s3.amazonaws.com/uploads/u1/t.mp4" });
    const full = { ...settings, speakerMode: "single", facecamBox: { x: 0, y: 0, w: 0.5, h: 0.5 } };
    await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings: full }));
    expect(await sent(web.autoClip)).toMatchObject({ facecamBox: null, zoomStyle: "jump", aiVideoBroll: false });
  });

  it("imports a link, and removes the project if the run is refused", async () => {
    web.autoClip.mockResolvedValue(json({ error: "Not enough Clip Minutes (need 45, have 30)" }, 402));
    const res = await POST(req({ type: "autoclip", source: { kind: "link", url: "https://vimeo.com/76979871" }, settings }));
    expect([res.status, (await res.json()).error]).toEqual([402, "Not enough Clip Minutes (need 45, have 30)"]);
    expect(await sent(web.importUrl)).toEqual({ url: "https://vimeo.com/76979871" });
    expect(web.deleteProject).toHaveBeenCalledOnce();
  });

  it("turns the web's insufficient-minutes refusal into a sentence, a code and the numbers", async () => {
    assetFindFirst.mockResolvedValue({ name: "Ep42.mp4", url: "https://b.s3.amazonaws.com/uploads/u1/ep42.mp4" });
    web.autoClip.mockResolvedValue(json({ error: "insufficient_minutes", required: 45, balance: 30, overflowCredits: 5 }, 402));
    const res = await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings }));
    expect([res.status, await res.json()]).toEqual([
      402,
      { error: "This video needs 45 Clip Minutes and you have 30.", code: "insufficient_minutes", required: 45, balance: 30, overflowCredits: 5 },
    ]);
    expect(web.deleteProject).toHaveBeenCalledOnce();
  });

  it("refuses someone else's (or a missing) video before creating anything", async () => {
    assetFindFirst.mockResolvedValue(null);
    expect((await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "theirs" }, settings }))).status).toBe(404);
    expect(web.createProject).not.toHaveBeenCalled();
  });

  it("answers a replayed key with the first run instead of charging again (QA-T5)", async () => {
    assetFindFirst.mockResolvedValue({ name: "Ep42.mp4", url: "https://b.s3.amazonaws.com/uploads/u1/ep42.mp4" });
    const body = { type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings, idempotencyKey: "m-replay-1" };
    const first = await POST(req(body));
    const again = await POST(req(body));
    expect([first.status, await first.json()]).toEqual([202, { jobId: "run_p1" }]);
    expect([again.status, await again.json()]).toEqual([202, { jobId: "run_p1" }]);
    expect(web.createProject).toHaveBeenCalledOnce();
    expect(web.autoClip).toHaveBeenCalledOnce();
    expect(await sent(web.autoClip)).not.toHaveProperty("idempotencyKey");
  });

  it("says a replay is still starting, and frees the key when the run is refused", async () => {
    store.set("mobile:autoclip:idem:u1:m-busy-001", "pending");
    const busy = await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings, idempotencyKey: "m-busy-001" }));
    expect([busy.status, (await busy.json()).code]).toEqual([409, "already_starting"]);
    expect(web.createProject).not.toHaveBeenCalled();

    assetFindFirst.mockResolvedValue({ name: "Ep42.mp4", url: "https://b.s3.amazonaws.com/uploads/u1/ep42.mp4" });
    web.autoClip.mockResolvedValueOnce(json({ error: "Not enough Clip Minutes (need 45, have 30)" }, 402));
    const refused = await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings, idempotencyKey: "m-retry-01" }));
    expect(refused.status).toBe(402);
    expect(store.has("mobile:autoclip:idem:u1:m-retry-01")).toBe(false);
  });

  it("refuses links the app doesn't accept", async () => {
    expect((await POST(req({ type: "autoclip", source: { kind: "link", url: "https://evil.example/v.mp4" }, settings }))).status).toBe(400);
  });

  it("refuses YouTube links from the app before creating anything (D3)", async () => {
    const res = await POST(req({ type: "autoclip", source: { kind: "link", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, settings }));
    expect([res.status, await res.json()]).toEqual([
      422,
      { error: "YouTube links aren't supported in the app yet. Upload the file instead.", code: "link_not_supported" },
    ]);
    expect(web.createProject).not.toHaveBeenCalled();
  });
});

describe("editor clip tools (EDIT-T2)", () => {
  const range = { assetId: "a9", srcIn: 4, duration: 12, speed: 1 };

  it("dubs through the web editor's route and tracks it as edt_", async () => {
    editorDub.mockResolvedValue(json({ jobId: "g77", creditsCharged: 20 }, 202));
    const res = await POST(req({ type: "editor-ai", tool: "dub", targetLang: "hi", ...range, idempotencyKey: "m-dub-0001" }));
    expect([res.status, await res.json()]).toEqual([202, { jobId: "edt_g77" }]);
    expect(await sent(editorDub)).toEqual({ ...range, targetLang: "hi", idempotencyKey: "m-dub-0001" });
  });

  it("removes subtitles, and follows the first job on a replayed key", async () => {
    editorSubs.mockResolvedValue(json({ error: "This was already requested.", code: "duplicate_request", jobId: "g78" }, 409));
    const res = await POST(req({ type: "editor-ai", tool: "remove-subtitles", ...range, idempotencyKey: "m-subs-001" }));
    expect([res.status, await res.json()]).toEqual([202, { jobId: "edt_g78" }]);
    expect(await sent(editorSubs)).not.toHaveProperty("targetLang");
  });

  it("needs a language to dub, and passes the plan gate and credit shortfall on as codes", async () => {
    expect((await POST(req({ type: "editor-ai", tool: "dub", ...range }))).status).toBe(400);
    expect(editorDub).not.toHaveBeenCalled();
    editorSubs.mockResolvedValueOnce(json({ error: "Subtitle removal requires the pro plan or higher.", requiredTier: "pro", upgradeUrl: "/pricing" }, 403));
    expect(await (await POST(req({ type: "editor-ai", tool: "remove-subtitles", ...range }))).json()).toMatchObject({ code: "plan_required", requiredTier: "pro" });
    editorSubs.mockResolvedValueOnce(json({ error: "Not enough credits (needs 9).", code: "insufficient_credits", required: 9 }, 402));
    expect(await (await POST(req({ type: "editor-ai", tool: "remove-subtitles", ...range }))).json()).toEqual({ error: "This needs 9 AI credits.", code: "insufficient_credits", required: 9 });
  });
});

describe("4K export (EDIT-T3)", () => {
  it("passes the quality on, and turns the web's 4K refusals into codes", async () => {
    web.render.mockResolvedValueOnce(json({ ok: true }, 202));
    expect((await POST(req({ type: "export", projectId: "p1", quality: "4k" }))).status).toBe(202);
    expect(await sent(web.render)).toEqual({ projectId: "p1", quality: "4k" });
    web.render.mockResolvedValueOnce(json({ error: "quality_locked", message: "4K export is on the Pro and Agency plans.", requiredTier: "pro" }, 403));
    expect(await (await POST(req({ type: "export", projectId: "p1", quality: "4k" }))).json()).toEqual({ error: "4K export is on the Pro and Agency plans.", code: "plan_required", requiredTier: "pro" });
    web.render.mockResolvedValueOnce(json({ error: "quality_too_long", message: "4K export takes videos up to 5 minutes." }, 400));
    expect(await (await POST(req({ type: "export", projectId: "p1", quality: "4k" }))).json()).toMatchObject({ code: "quality_too_long" });
  });

  it("sends no quality for a plain export (older apps)", async () => {
    web.render.mockResolvedValueOnce(json({ ok: true }, 202));
    await POST(req({ type: "export", projectId: "p1" }));
    expect(await sent(web.render)).toEqual({ projectId: "p1" });
  });
});

describe("free utilities (TOOL-T6)", () => {
  it("starts on an asset and tracks the job by its Generation", async () => {
    startUtility.mockResolvedValue(json({ jobId: "g50", creditsCharged: 0 }, 202));
    const res = await POST(req({ type: "utility", tool: "video-compressor", assetId: "a9", quality: "high", resolution: "720p", idempotencyKey: "m-util-0001" }));
    expect([res.status, await res.json()]).toEqual([202, { jobId: "edt_g50" }]);
    expect(startUtility.mock.calls[0]![2]).toEqual({ tool: "video-compressor", assetId: "a9", quality: "high", resolution: "720p", mode: undefined, idempotencyKey: "m-util-0001" });
  });

  it("follows a replayed key, says when the day's free uses are gone, and respects maintenance", async () => {
    startUtility.mockResolvedValueOnce(json({ error: "This was already requested.", code: "duplicate_request", jobId: "g51" }, 409));
    expect(await (await POST(req({ type: "utility", tool: "mp3-converter", assetId: "a9" }))).json()).toEqual({ jobId: "edt_g51" });
    startUtility.mockResolvedValueOnce(json({ error: "You've used today's 5 free MP3 conversions. Upgrade for 50 a day, or try again tomorrow." }, 429));
    expect(await (await POST(req({ type: "utility", tool: "mp3-converter", assetId: "a9" }))).json()).toEqual({ error: "You've used today's 5 free MP3 conversions. Try again tomorrow.", code: "fair_use" });
    inMaintenance.add("audio-balancer");
    expect((await POST(req({ type: "utility", tool: "audio-balancer", assetId: "a9" }))).status).toBe(503);
    expect(startUtility).toHaveBeenCalledTimes(2);
  });
});

describe("photo edit (TOOL-T2)", () => {
  it("edits with the Auto model and one result, tracked by its Generation", async () => {
    web.photoEdit.mockResolvedValue(json({ jobId: "pe1", generationId: "g31", chainId: "c1", model: "edit-gemini-flash", credits: 2 }, 202));
    const res = await POST(req({ type: "photo-edit", action: "edit", assetId: "a3", prompt: "Make the sky golden", idempotencyKey: "m-photo-001" }));
    expect([res.status, await res.json()]).toEqual([202, { jobId: "gen_g31" }]);
    expect(await sent(web.photoEdit)).toEqual({ action: "edit", assetId: "a3", prompt: "Make the sky golden", model: "auto", variations: 1, idempotencyKey: "m-photo-001" });
  });

  it("sends only what each action needs, and needs a prompt to edit", async () => {
    web.photoEdit.mockImplementation(async () => json({ jobId: "pe2", generationId: "g32" }, 202));
    await POST(req({ type: "photo-edit", action: "upscale", assetId: "a3", upscaleFactor: 4, prompt: "ignored" }));
    expect(await sent(web.photoEdit)).toEqual({ action: "upscale", assetId: "a3", upscaleFactor: 4, variations: 1 });
    expect((await POST(req({ type: "photo-edit", action: "edit", assetId: "a3" }))).status).toBe(400);
    expect((await POST(req({ type: "photo-edit", action: "erase", assetId: "a3" }))).status).toBe(400);
  });

  it("passes the plan gate on as a code", async () => {
    web.photoEdit.mockResolvedValue(json({ error: "This needs the creator plan or higher.", requiredTier: "creator", upgradeUrl: "/pricing" }, 403));
    expect(await (await POST(req({ type: "photo-edit", action: "upscale", assetId: "a3" }))).json()).toMatchObject({ code: "plan_required", requiredTier: "creator" });
  });
});

describe("tools and export", () => {
  it("tracks an AI image by the Generation the web route charged", async () => {
    web.image.mockResolvedValue(json({ jobId: "mem-1", generationId: "g1" }, 202));
    const res = await POST(req({ type: "ai-image", prompt: "neon city at night", modelId: "seedream-5.0", ratio: "9:16" }));
    expect(await res.json()).toEqual({ jobId: "gen_g1" });
    expect(await sent(web.image)).toEqual({ prompt: "neon city at night", model: "seedream-5.0", ratio: "9:16" });
  });

  it("passes the web's refusal through (credits, plan)", async () => {
    web.voiceover.mockResolvedValue(json({ error: "Insufficient credits (need 2)" }, 402));
    const res = await POST(req({ type: "voiceover", text: "Hello there", voiceId: "brian" }));
    expect([res.status, (await res.json()).error]).toEqual([402, "Insufficient credits (need 2)"]);
  });

  it("feeds an audio tool the caller's own asset as a file", async () => {
    assetFindFirst.mockResolvedValue({ name: "take3.mp3", s3Key: "uploads/u1/take3.mp3", mimeType: "audio/mpeg", size: 1000, kind: "audio" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
    web.enhance.mockResolvedValue(json({ jobId: "mem-2", generationId: "g2" }, 202));
    const res = await POST(req({ type: "enhance-speech", assetId: "a2", idempotencyKey: "k-12345678" }));
    expect(await res.json()).toEqual({ jobId: "gen_g2" });
    const form = await (web.enhance.mock.calls[0]![0] as NextRequest).formData();
    const file = form.get("file") as File;
    expect([file.name, file.type, file.size, form.get("idempotencyKey")]).toEqual(["take3.mp3", "audio/mpeg", 3, "k-12345678"]);
    vi.unstubAllGlobals();
  });

  it("sends the voice changer the recording, the voice and its settings", async () => {
    assetFindFirst.mockResolvedValue({ name: "take3.mp3", s3Key: "uploads/u1/take3.mp3", mimeType: "audio/mpeg", size: 1000, kind: "audio" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
    web.voiceChanger.mockResolvedValue(json({ jobId: "mem-3", generationId: "g3" }, 202));
    const res = await POST(req({ type: "voice-changer", assetId: "a2", voiceId: "aria", removeNoise: true, speed: 1.1 }));
    expect(await res.json()).toEqual({ jobId: "gen_g3" });
    const form = await (web.voiceChanger.mock.calls[0]![0] as NextRequest).formData();
    expect([(form.get("audio") as File).name, form.get("voiceSlug"), form.get("removeNoise"), form.get("speed")]).toEqual(["take3.mp3", "aria", "true", "1.1"]);
    vi.unstubAllGlobals();
  });

  it("gives face swap both photos, the face first", async () => {
    assetFindFirst.mockImplementation(async ({ where }: { where: { id: string } }) => ({ name: `${where.id}.jpg`, s3Key: `uploads/u1/${where.id}.jpg`, mimeType: "image/jpeg", size: 10, kind: "image" }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]))));
    web.faceSwap.mockResolvedValue(json({ jobId: "mem-4", generationId: "g4" }));
    const res = await POST(req({ type: "face-swap", faceAssetId: "me", targetAssetId: "poster", consent: true }));
    expect(await res.json()).toEqual({ jobId: "gen_g4" });
    const form = await (web.faceSwap.mock.calls[0]![0] as NextRequest).formData();
    expect([(form.get("characterImage") as File).name, (form.get("targetImage") as File).name]).toEqual(["me.jpg", "poster.jpg"]);
    vi.unstubAllGlobals();
  });

  it("refuses the wrong kind of file, and says which plan a tool needs", async () => {
    assetFindFirst.mockResolvedValue({ name: "song.mp3", s3Key: "k", mimeType: "audio/mpeg", size: 10, kind: "audio" });
    let res = await POST(req({ type: "background-remover", assetId: "a1" }));
    expect([res.status, (await res.json()).code]).toEqual([400, "wrong_kind"]);
    expect(web.bgRemover).not.toHaveBeenCalled();
    assetFindFirst.mockResolvedValue({ name: "talk.mp4", s3Key: "k", mimeType: "video/mp4", size: 10, kind: "video" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]))));
    web.subtitles.mockResolvedValue(json({ error: "Subtitle Remover requires the pro plan or higher.", requiredTier: "pro", upgradeUrl: "/pricing" }, 403));
    res = await POST(req({ type: "subtitle-remover", assetId: "v1" }));
    expect([res.status, await res.json()]).toEqual([403, { error: "Subtitle Remover requires the pro plan or higher.", code: "plan_required", requiredTier: "pro" }]);
    vi.unstubAllGlobals();
  });

  it("starts an export and tracks it by its project", async () => {
    web.render.mockResolvedValue(json({ jobId: "p9-x" }));
    expect(await (await POST(req({ type: "export", projectId: "p9" }))).json()).toEqual({ jobId: "exp_p9" });
  });

  it("says an export's credit shortfall in words, and flags one already rendering", async () => {
    web.render.mockResolvedValue(json({ error: "insufficient_credits", required: 1, balance: 0 }, 402));
    let res = await POST(req({ type: "export", projectId: "p9" }));
    expect([res.status, await res.json()]).toEqual([402, { error: "Exporting needs 1 AI credit and you have 0.", code: "insufficient_credits", required: 1, balance: 0 }]);
    web.render.mockResolvedValue(json({ error: "Project is already rendering" }, 409));
    res = await POST(req({ type: "export", projectId: "p9" }));
    expect([res.status, await res.json()]).toEqual([409, { error: "This video is already exporting.", code: "already_rendering" }]);
  });
});

describe("cloned voices", () => {
  it("speaks with the caller's own cloned voice, by its ElevenLabs id", async () => {
    cloneFindFirst.mockResolvedValueOnce({ elevenLabsVoiceId: "el_maya" });
    web.voiceover.mockResolvedValue(json({ generationId: "g1" }, 202));
    await POST(req({ type: "voiceover", text: "Hello there", voiceId: "clone:cv1" }));
    expect(cloneFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "cv1", userId: "u1" } }));
    expect((await sent(web.voiceover)).voiceId).toBe("el_maya");
  });

  it("refuses someone else's cloned voice without calling the voice tool", async () => {
    cloneFindFirst.mockResolvedValueOnce(null);
    const res = await POST(req({ type: "voiceover", text: "Hello there", voiceId: "clone:theirs" }));
    expect([res.status, (await res.json()).code]).toEqual([404, "voice_not_found"]);
    expect(web.voiceover).not.toHaveBeenCalled();
  });
});

describe("feature maintenance", () => {
  it("refuses a job for a feature in maintenance before any web route runs (nothing charged)", async () => {
    inMaintenance.add("ai-voiceover");
    const res = await POST(req({ type: "voiceover", text: "Hello there", voiceId: "brian" }));
    expect([res.status, await res.json()]).toEqual([
      503,
      { error: "Under maintenance. Please check after some time.", maintenance: true, feature: "ai-voiceover" },
    ]);
    expect(web.voiceover).not.toHaveBeenCalled();
    expect(cloneFindFirst).not.toHaveBeenCalled();
  });

  it("refuses an AutoClip job without creating a project", async () => {
    inMaintenance.add("auto-clip");
    const res = await POST(req({ type: "autoclip", source: { kind: "asset", assetId: "a1" }, settings }));
    expect(res.status).toBe(503);
    expect(web.createProject).not.toHaveBeenCalled();
    expect(web.autoClip).not.toHaveBeenCalled();
  });

  it("leaves other features running", async () => {
    inMaintenance.add("auto-clip");
    web.image.mockResolvedValue(json({ generationId: "g1" }));
    const res = await POST(req({ type: "ai-image", prompt: "neon city at night", modelId: "seedream-5.0", ratio: "9:16" }));
    expect(res.status).toBe(202);
    expect(web.image).toHaveBeenCalledOnce();
  });
});
