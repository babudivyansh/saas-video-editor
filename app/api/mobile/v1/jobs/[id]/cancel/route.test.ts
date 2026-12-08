import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// POST /jobs/:id/cancel (JOB-T1): reaches the web route's own cancel (which
// refunds), only for the caller's unfinished AI tool jobs.

const webImageCancel = vi.fn();
vi.mock("@/app/api/tools/image-generator/route", () => ({ DELETE: webImageCancel }));
vi.mock("@/app/api/tools/background-remover/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/enhance-speech/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/face-swap/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/subtitle-remover/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/vocal-remover/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/voice-changer/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/voiceover/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/app/api/tools/photo-edit/route", () => ({ DELETE: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));
const readJob = vi.fn();
// Not the real module: it pulls in the render queue, whose worker heartbeat would start here.
vi.mock("@/lib/mobile/jobs", () => ({
  readJob,
  webJobKey: (g: string) => `mobile:webjob:${g}`,
  parseJobId: (id: string) => {
    const m = /^(gen|run|exp|edt)_(.+)$/.exec(id);
    return m ? { kind: m[1], id: m[2] } : null;
  },
}));
const store = new Map<string, string>();
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(async (k: string) => store.get(k) ?? null), del: vi.fn(async (k: string) => void store.delete(k)) } }));

const { POST } = await import("./route");
const call = (id: string) =>
  POST(new NextRequest(`http://localhost/api/mobile/v1/jobs/${id}/cancel`, { method: "POST", headers: { authorization: "Bearer acc" } }), { params: Promise.resolve({ id }) });
const job = (over: Record<string, unknown>) => ({ id: "gen_g1", type: "ai-image", status: "running", progress: 40, stage: null, error: null, createdAt: "", result: null, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
});

describe("POST /jobs/:id/cancel", () => {
  it("cancels through the web route with its own job id, which refunds", async () => {
    readJob.mockResolvedValue(job({}));
    store.set("mobile:webjob:g1", "web-job-7");
    webImageCancel.mockResolvedValue(NextResponse.json({ ok: true }));
    const res = await call("gen_g1");
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(readJob).toHaveBeenCalledWith("u1", "gen_g1", { statusesV2: true });
    const inner = webImageCancel.mock.calls[0]![0] as NextRequest;
    expect([inner.method, inner.nextUrl.searchParams.get("jobId"), inner.headers.get("authorization")]).toEqual(["DELETE", "web-job-7", "Bearer acc"]);
    expect(store.has("mobile:webjob:g1")).toBe(false);
  });

  it("404s someone else's job (readJob scopes to the caller)", async () => {
    readJob.mockResolvedValue(null);
    expect((await call("gen_theirs")).status).toBe(404);
    expect(webImageCancel).not.toHaveBeenCalled();
  });

  it("won't cancel AutoClip runs, exports or finished jobs", async () => {
    readJob.mockResolvedValue(job({ id: "run_p1", type: "autoclip" }));
    expect((await (await call("run_p1")).json()).code).toBe("not_cancellable");
    readJob.mockResolvedValue(job({ status: "done" }));
    expect((await (await call("gen_g1")).json()).code).toBe("finished");
    expect(webImageCancel).not.toHaveBeenCalled();
  });

  it("says it's too late when the web job is gone or already saving", async () => {
    readJob.mockResolvedValue(job({}));
    expect((await (await call("gen_g1")).json()).code).toBe("finished");
    store.set("mobile:webjob:g1", "web-job-7");
    webImageCancel.mockResolvedValue(NextResponse.json({ error: "Too late to cancel — your result is being saved." }, { status: 409 }));
    const res = await call("gen_g1");
    expect([res.status, (await res.json()).error]).toEqual([409, "Too late to cancel — your result is being saved."]);
  });
});
