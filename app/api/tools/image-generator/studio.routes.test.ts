import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Image Studio's supporting routes: server-side history (replaces the
// browser-only list) and saved styles.

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1" })) }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
vi.mock("@/lib/signed-media", () => ({ resignMediaUrl: vi.fn(async (u: string) => `${u}?signed`) }));

const findMany = vi.fn();
const styleFindMany = vi.fn();
const styleCount = vi.fn();
const styleCreate = vi.fn();
const styleDeleteMany = vi.fn();
const assetCount = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    generation: { findMany: (...a: unknown[]) => findMany(...a) },
    imageStyle: {
      findMany: (...a: unknown[]) => styleFindMany(...a),
      count: (...a: unknown[]) => styleCount(...a),
      create: (...a: unknown[]) => styleCreate(...a),
      deleteMany: (...a: unknown[]) => styleDeleteMany(...a),
    },
    asset: { count: (...a: unknown[]) => assetCount(...a) },
  },
}));

const history = await import("./history/route");
const styles = await import("./styles/route");
const styleById = await import("./styles/[id]/route");

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(url, { method: init?.method ?? "GET", ...(init?.body ? { body: JSON.stringify(init.body), headers: { "Content-Type": "application/json" } } : {}) });

beforeEach(() => vi.clearAllMocks());

describe("GET /api/tools/image-generator/history", () => {
  it("returns every image of a run, signed, with the settings Remix needs", async () => {
    findMany.mockResolvedValue([
      {
        id: "gen-new-000001", createdAt: new Date("2026-12-11T10:00:00Z"), modelId: "flux-2", prompt: "a fox", resultAssetId: "as1",
        result: {
          url: "https://b/1.png", model: "flux-2", mode: "image", prompt: "a fox", ratio: "16:9", stylePreset: "anime",
          referenceAssetIds: ["r1"], moreImages: [{ url: "https://b/2.png", assetId: "as2" }],
        },
      },
      // A row from before Image Studio: only the url and the model in result.
      { id: "gen-old-000001", createdAt: new Date("2026-11-30T10:00:00Z"), modelId: "gemini-flash-2.0", prompt: "old prompt", resultAssetId: null, result: { url: "https://b/old.png", model: "gemini-flash-2.0" } },
      // A row with no image at all is left out.
      { id: "gen-none-00001", createdAt: new Date("2026-11-29T10:00:00Z"), modelId: null, prompt: null, resultAssetId: null, result: null },
    ]);
    const res = await history.GET(req("http://localhost/api/tools/image-generator/history"));
    const data = await res.json();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1", toolSlug: "image-generator", status: "completed" } }));
    expect(data.items).toHaveLength(2);
    expect(data.items[0].images).toEqual([
      { url: "https://b/1.png?signed", assetId: "as1" },
      { url: "https://b/2.png?signed", assetId: "as2" },
    ]);
    expect(data.items[0].settings).toEqual(expect.objectContaining({ prompt: "a fox", model: "flux-2", ratio: "16:9", stylePreset: "anime", referenceAssetIds: ["r1"] }));
    expect(data.items[1].settings).toEqual(expect.objectContaining({ prompt: "old prompt", mode: "image", model: "gemini-flash-2.0" }));
    expect(data.nextCursor).toBeNull();
  });

  it("rejects a malformed cursor", async () => {
    const res = await history.GET(req("http://localhost/api/tools/image-generator/history?cursor=../../x"));
    expect(res.status).toBe(400);
  });
});

describe("saved styles", () => {
  it("creates a style from the user's own images only", async () => {
    styleCount.mockResolvedValue(0);
    assetCount.mockResolvedValue(1);
    styleCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "s1", ...data }));
    const res = await styles.POST(req("http://localhost/api/tools/image-generator/styles", { method: "POST", body: { name: "My look", prompt: "teal and orange", referenceAssetIds: ["a1", "a1"] } }));
    expect(res.status).toBe(201);
    expect(assetCount).toHaveBeenCalledWith({ where: { id: { in: ["a1"] }, userId: "u1", kind: "image", archivedAt: null } });
    expect(styleCreate).toHaveBeenCalledWith(expect.objectContaining({ data: { userId: "u1", name: "My look", prompt: "teal and orange", referenceAssetIds: ["a1"] } }));
  });

  it("refuses someone else's image", async () => {
    styleCount.mockResolvedValue(0);
    assetCount.mockResolvedValue(0);
    const res = await styles.POST(req("http://localhost/api/tools/image-generator/styles", { method: "POST", body: { name: "x", referenceAssetIds: ["theirs"] } }));
    expect(res.status).toBe(404);
    expect(styleCreate).not.toHaveBeenCalled();
  });

  it("needs a name and either words or an image, and caps the count", async () => {
    expect((await styles.POST(req("http://localhost/x", { method: "POST", body: { prompt: "y" } }))).status).toBe(400);
    expect((await styles.POST(req("http://localhost/x", { method: "POST", body: { name: "y" } }))).status).toBe(400);
    styleCount.mockResolvedValue(20);
    expect((await styles.POST(req("http://localhost/x", { method: "POST", body: { name: "y", prompt: "z" } }))).status).toBe(409);
  });

  it("deletes only the user's own style", async () => {
    styleDeleteMany.mockResolvedValue({ count: 0 });
    const res = await styleById.DELETE(req("http://localhost/x", { method: "DELETE" }), { params: Promise.resolve({ id: "s9" }) });
    expect(styleDeleteMany).toHaveBeenCalledWith({ where: { id: "s9", userId: "u1" } });
    expect(res.status).toBe(404);
  });
});
