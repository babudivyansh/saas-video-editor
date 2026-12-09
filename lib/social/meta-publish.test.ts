// @vitest-environment node
//
// Posting to Instagram (Reels) and Facebook Pages through the Graph API
// (lib/social/meta-publish.ts): the calls made, waiting on Instagram's
// processing, and how Meta's errors are sorted.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));

const { NeedsReauthError } = await import("./google");
const mp = await import("./meta-publish");

type Call = { url: string; method: string; body: URLSearchParams | null };
function mockGraph(answers: Array<{ status?: number; json: unknown }>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: (init?.body as URLSearchParams) ?? null });
    const a = answers.shift();
    if (!a) throw new Error(`unexpected call ${url}`);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

const input = { accountId: "ig1", token: "page-tok", videoUrl: "https://s3.example/clip.mp4?sig=1", caption: "Watch this\n\n#a", title: "The hook" };

afterEach(() => vi.unstubAllGlobals());

describe("publishInstagramReel", () => {
  it("creates a Reels container, waits for FINISHED, publishes and returns the permalink", async () => {
    const calls = mockGraph([
      { json: { id: "cont1" } },
      { json: { status_code: "IN_PROGRESS" } },
      { json: { status_code: "FINISHED" } },
      { json: { id: "media1" } },
      { json: { permalink: "https://www.instagram.com/reel/abc/" } },
    ]);
    const out = await mp.publishInstagramReel(input, { intervalMs: 1 });
    expect(out).toEqual({ videoId: "media1", permalink: "https://www.instagram.com/reel/abc/" });
    expect(calls[0].url).toBe("https://graph.facebook.com/v22.0/ig1/media");
    expect(calls[0].method).toBe("POST");
    expect(Object.fromEntries(calls[0].body!)).toMatchObject({ media_type: "REELS", video_url: input.videoUrl, caption: input.caption, access_token: "page-tok" });
    expect(calls[1].url).toContain("/cont1?");
    expect(calls[3].url).toBe("https://graph.facebook.com/v22.0/ig1/media_publish");
    expect(calls[3].body!.get("creation_id")).toBe("cont1");
  });

  it("fails when Instagram can't process the video, and gives up after the timeout", async () => {
    mockGraph([{ json: { id: "cont1" } }, { json: { status_code: "ERROR", status: "Error: bad codec" } }]);
    await expect(mp.publishInstagramReel(input, { intervalMs: 1 })).rejects.toThrow(/bad codec/);
    mockGraph([{ json: { id: "cont1" } }, { json: { status_code: "IN_PROGRESS" } }]);
    await expect(mp.publishInstagramReel(input, { intervalMs: 1, timeoutMs: 0 })).rejects.toThrow(/too long/);
  });

  it("sorts Meta's errors: a missing scope asks for a reconnect, the posting limit waits", async () => {
    mockGraph([{ status: 403, json: { error: { code: 10, message: "Application does not have permission" } } }]);
    const reauth = await mp.publishInstagramReel(input).catch((e) => e);
    expect(reauth).toBeInstanceOf(NeedsReauthError);
    expect(reauth.message).toBe("Reconnect your Instagram account to allow posting.");

    mockGraph([{ status: 400, json: { error: { code: 9, error_subcode: 2207042, message: "limit reached" } } }]);
    const limit = await mp.publishInstagramReel(input).catch((e) => e);
    expect(limit).toBeInstanceOf(mp.MetaPostLimitError);
    expect(limit.provider).toBe("instagram");

    mockGraph([{ status: 500, json: { error: { code: 2, message: "unexpected" } } }]);
    await expect(mp.publishInstagramReel(input)).rejects.toBeInstanceOf(mp.MetaPublishError);
  });
});

describe("publishFacebookVideo", () => {
  it("posts the video to the Page by URL and builds its link", async () => {
    const calls = mockGraph([{ json: { id: "vid9" } }]);
    const out = await mp.publishFacebookVideo({ ...input, accountId: "page1" });
    expect(out).toEqual({ videoId: "vid9", permalink: "https://www.facebook.com/page1/videos/vid9" });
    expect(calls[0].url).toBe("https://graph.facebook.com/v22.0/page1/videos");
    expect(Object.fromEntries(calls[0].body!)).toMatchObject({ file_url: input.videoUrl, description: input.caption, title: "The hook", published: "true" });
  });

  it("asks for a reconnect when the token is dead", async () => {
    mockGraph([{ status: 400, json: { error: { code: 190, message: "Session expired" } } }]);
    const e = await mp.publishFacebookVideo(input).catch((x) => x);
    expect(e).toBeInstanceOf(NeedsReauthError);
    expect(e.message).toContain("Facebook");
  });
});
