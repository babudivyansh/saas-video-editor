import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/auto-edit/suggest: free to the user, so every path that would
// cost Clipiro money is guarded — coming-soon gate, length, daily cap, cache.

const s = vi.hoisted(() => ({
  live: true,
  admin: false,
  asset: { id: "a1", kind: "video", duration: 40 } as Record<string, unknown> | null,
  cached: null as null | { templateId: string; reason: string | null },
  slot: true,
  pick: { templateId: "story-time", reason: "It sounds like a personal story with a twist.", fromModel: true },
  sttFails: false,
}));
const transcribeTake = vi.fn(async (..._a: unknown[]) => {
  if (s.sttFails) throw new Error("STT down");
  return { words: [{ word: "hi", start: 0, end: 300 }], durationSec: 40 };
});
const setCachedSuggestion = vi.fn(async (..._a: unknown[]) => {});

vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(async () => ({ userId: "u1" })),
  getUserTier: vi.fn(async () => "pro"),
  requireAdmin: vi.fn(async () => (s.admin ? { userId: "u1" } : null)),
}));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/transcription-runtime", () => ({ getTranscriptionRuntimeHealth: () => ({ ok: true }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { asset: { findFirst: vi.fn(async () => s.asset) } } }));
vi.mock("@/lib/auto-edit/launch", () => ({ get AUTO_EDIT_LIVE() { return s.live; }, AUTO_EDIT_COMING_SOON_MESSAGE: "soon" }));
vi.mock("@/lib/auto-edit/billing", () => ({ autoEditLengthRefusal: (sec: number) => (sec > 180 ? "too long" : null) }));
vi.mock("@/lib/auto-edit/plan", () => ({ chooseAutoEditTemplate: vi.fn(async () => s.pick) }));
vi.mock("@/lib/auto-edit/run", () => ({ transcribeTake: (...a: unknown[]) => transcribeTake(...a) }));
vi.mock("@/lib/auto-edit/suggest", () => ({
  getCachedSuggestion: vi.fn(async () => s.cached),
  setCachedSuggestion: (...a: unknown[]) => setCachedSuggestion(...a),
  takeSuggestionSlot: vi.fn(async () => s.slot),
}));

const { POST } = await import("./route");
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/auto-edit/suggest", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  Object.assign(s, { live: true, admin: false, asset: { id: "a1", kind: "video", duration: 40 }, cached: null, slot: true, sttFails: false });
  s.pick = { templateId: "story-time", reason: "It sounds like a personal story with a twist.", fromModel: true };
  transcribeTake.mockClear();
  setCachedSuggestion.mockClear();
});

describe("POST /api/auto-edit/suggest", () => {
  it("transcribes, picks a style with a reason, and caches it", async () => {
    const res = await post({ assetId: "a1" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ templateId: "story-time", reason: "It sounds like a personal story with a twist." });
    expect(transcribeTake).toHaveBeenCalledTimes(1);
    expect(setCachedSuggestion).toHaveBeenCalledWith("a1", { templateId: "story-time", reason: "It sounds like a personal story with a twist." });
  });

  it("answers from the cache without transcribing", async () => {
    s.cached = { templateId: "listicle", reason: null };
    expect(await (await post({ assetId: "a1" })).json()).toEqual({ templateId: "listicle", reason: null });
    expect(transcribeTake).not.toHaveBeenCalled();
  });

  it("costs nothing past the daily cap, for a too-long take, or when the model falls back", async () => {
    s.slot = false;
    expect((await post({ assetId: "a1" })).status).toBe(204);
    s.slot = true;
    s.asset = { id: "a1", kind: "video", duration: 400 };
    expect((await post({ assetId: "a1" })).status).toBe(204);
    expect(transcribeTake).not.toHaveBeenCalled();
    s.asset = { id: "a1", kind: "video", duration: 40 };
    s.pick = { templateId: "bold-talker", reason: null, fromModel: false };
    expect((await post({ assetId: "a1" })).status).toBe(204);
    expect(setCachedSuggestion).not.toHaveBeenCalled();
  });

  it("an STT failure just means no suggestion", async () => {
    s.sttFails = true;
    expect((await post({ assetId: "a1" })).status).toBe(204);
  });

  it("Coming soon: only admins trigger it", async () => {
    s.live = false;
    expect((await post({ assetId: "a1" })).status).toBe(403);
    expect(transcribeTake).not.toHaveBeenCalled();
    s.admin = true;
    expect((await post({ assetId: "a1" })).status).toBe(200);
  });

  it("404s for someone else's or a non-video asset", async () => {
    s.asset = null;
    expect((await post({ assetId: "a1" })).status).toBe(404);
  });
});
