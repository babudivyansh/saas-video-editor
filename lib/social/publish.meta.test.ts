// @vitest-environment node
//
// runPost with Meta posting switched on (META_PUBLISH_ENABLED): Instagram and
// Facebook posts go out by themselves, from a presigned link, outside the
// YouTube quota; Meta's posting limit puts the post back.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(async (_a: unknown) => ({ count: 1 })),
  update: vi.fn(async (_a: unknown) => ({})),
  notify: vi.fn(async (_a: unknown) => {}),
  ig: vi.fn(async (..._a: unknown[]) => ({ videoId: "m1", permalink: "https://www.instagram.com/reel/m1/" })),
  fb: vi.fn(async (..._a: unknown[]) => ({ videoId: "v1", permalink: "https://www.facebook.com/page1/videos/v1" })),
  incr: vi.fn(async () => 1),
  kv: new Map<string, string>(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    clipPublish: { findUnique: h.findUnique, updateMany: h.updateMany, update: h.update, count: vi.fn(async () => 0) },
    socialAccount: { update: vi.fn(async () => ({})) },
  },
}));
vi.mock("@/lib/env", () => ({ env: { META_PUBLISH_ENABLED: "true" } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/notify", () => ({ notify: h.notify }));
vi.mock("@/lib/redis", () => ({
  redis: {
    incrWithExpire: h.incr,
    decrFloor: vi.fn(async () => {}),
    get: vi.fn(async (k: string) => h.kv.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void h.kv.set(k, v)),
  },
}));
vi.mock("@/lib/social/service", () => ({ getValidAccessToken: vi.fn(async () => "page-tok") }));
vi.mock("@/lib/social/meta-publish", async (orig) => ({
  ...(await orig<typeof import("@/lib/social/meta-publish")>()),
  publishInstagramReel: (...a: unknown[]) => h.ig(...a),
  publishFacebookVideo: (...a: unknown[]) => h.fb(...a),
}));
vi.mock("@/utils/s3-upload", () => ({
  openS3ObjectStream: vi.fn(),
  getPresignedUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));

const { MetaPostLimitError } = await import("@/lib/social/meta-publish");
const pub = await import("./publish");

const S3 = "https://bucket.s3.ap-south-1.amazonaws.com";
const row = (provider: string, over: Record<string, unknown> = {}) => ({
  id: "p1", userId: "u1", status: "pending", title: null, caption: "Watch this", hashtags: ["#a"], privacy: "public",
  socialAccountId: "acc1",
  clip: { id: "c1", index: 0, title: "The hook", videoUrl: `${S3}/clips/c1.mp4`, thumbnailUrl: null, status: "ready", durationSec: 30, aspectRatio: "9:16" },
  asset: null,
  socialAccount: { id: "acc1", provider, providerAccountId: provider === "instagram" ? "ig1" : "page1", status: "active" },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.kv.clear();
  h.updateMany.mockResolvedValue({ count: 1 });
});

describe("runPost with Meta posting on", () => {
  it("counts Instagram and Facebook as auto-publish providers", () => {
    expect([...pub.AUTO_PUBLISH_PROVIDERS].sort()).toEqual(["facebook", "instagram", "youtube"]);
  });

  it("posts an Instagram Reel from a presigned link, outside the YouTube quota", async () => {
    h.findUnique.mockResolvedValue(row("instagram"));
    expect(await pub.runPost("p1")).toBe("published");
    expect(h.ig).toHaveBeenCalledWith({ accountId: "ig1", token: "page-tok", videoUrl: "https://signed.example/clips/c1.mp4", caption: "Watch this\n\n#a", title: "The hook" });
    expect(h.incr).not.toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "linked", providerPostId: "m1", permalink: "https://www.instagram.com/reel/m1/" }) }));
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ type: "social_post_published", title: "Posted to Instagram" }));
  });

  it("posts to a Facebook Page", async () => {
    h.findUnique.mockResolvedValue(row("facebook"));
    expect(await pub.runPost("p1")).toBe("published");
    expect(h.fb).toHaveBeenCalledWith(expect.objectContaining({ accountId: "page1" }));
  });

  it("puts the post back and pauses the account when Meta's posting limit is hit", async () => {
    h.findUnique.mockResolvedValue(row("instagram"));
    h.ig.mockRejectedValueOnce(new MetaPostLimitError("instagram", "limit"));
    expect(await pub.runPost("p1")).toBe("busy");
    expect(h.updateMany).toHaveBeenLastCalledWith({ where: { id: "p1", status: "publishing" }, data: { status: "pending", failureReason: pub.metaLimitReason("instagram") } });
    expect(await pub.channelPaused("acc1")).toBe(true);
    expect(h.notify).not.toHaveBeenCalled();
  });
});
