import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// rate-limit imports Redis, which parses the full server env at import.
vi.mock("./rate-limit", () => ({ getClientIp: () => "203.0.113.7" }));

import { buildCapiPayload, markMetaSignup, sendMetaServerEvent } from "./meta-capi";

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function req(cookie = "", headers: Record<string, string> = {}) {
  return new NextRequest("https://clipiro.com/api/billing/verify", {
    method: "POST",
    headers: { cookie, "user-agent": "Mozilla/5.0 test", ...headers },
  });
}

const evt = {
  eventName: "Purchase" as const,
  eventId: "pay_ABC123",
  user: { id: "user_1", email: "  Someone@Example.COM " },
  value: 499,
  currency: "INR",
  sourceUrl: "https://clipiro.com/pricing",
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("buildCapiPayload", () => {
  it("hashes identifiers, passes Meta's cookies through, and carries the shared event id", () => {
    const body = buildCapiPayload(req("_fbp=fb.1.123.456; _fbc=fb.1.123.clickid"), evt, 1_700_000_000);
    const [d] = body.data;
    expect(d).toMatchObject({
      event_name: "Purchase",
      event_id: "pay_ABC123",
      event_time: 1_700_000_000,
      action_source: "website",
      event_source_url: "https://clipiro.com/pricing",
      custom_data: { value: 499, currency: "INR" },
    });
    expect(d.user_data).toMatchObject({
      em: [sha("someone@example.com")],
      external_id: [sha("user_1")],
      fbp: "fb.1.123.456",
      fbc: "fb.1.123.clickid",
      client_user_agent: "Mozilla/5.0 test",
    });
    // Nothing raw leaves the server.
    expect(JSON.stringify(body)).not.toContain("example.com");
    expect(JSON.stringify(body)).not.toContain("user_1");
    expect(body).not.toHaveProperty("test_event_code");
  });

  it("adds the test event code only when configured", () => {
    vi.stubEnv("META_CAPI_TEST_EVENT_CODE", "TEST123");
    expect(buildCapiPayload(req(), evt)).toHaveProperty("test_event_code", "TEST123");
  });
});

describe("sendMetaServerEvent", () => {
  it("sends nothing without a Pixel id and token", async () => {
    await sendMetaServerEvent(req(), evt);
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    await sendMetaServerEvent(req(), evt);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends nothing for a visitor who switched Marketing off", async () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    vi.stubEnv("META_CAPI_ACCESS_TOKEN", "tok");
    await sendMetaServerEvent(req("cookie_consent_marketing=denied"), evt);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts to the dataset's /events with the token in the body, not the URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    vi.stubEnv("META_CAPI_ACCESS_TOKEN", "secret-token");
    await sendMetaServerEvent(req(), evt);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.0\/1234567890\/events$/);
    expect(url).not.toContain("secret-token");
    expect(JSON.parse(init.body as string).access_token).toBe("secret-token");
  });

  it("never throws when Meta is down", async () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    vi.stubEnv("META_CAPI_ACCESS_TOKEN", "tok");
    fetchMock.mockRejectedValueOnce(new Error("network"));
    await expect(sendMetaServerEvent(req(), evt)).resolves.toBeUndefined();
  });
});

describe("markMetaSignup", () => {
  it("hands the browser a single-use signup event cookie when the Pixel is on", () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    const res = NextResponse.json({});
    markMetaSignup(req(), res, { id: "user_1", email: "a@b.com" });
    const c = res.cookies.get("meta_evt");
    expect(c?.value).toMatch(/^CompleteRegistration\.[a-f0-9]{32}$/);
    expect(c?.maxAge).toBe(600);
    expect(c?.httpOnly).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled(); // no token configured
  });

  it("does nothing with Marketing off or no Pixel", () => {
    const res = NextResponse.json({});
    markMetaSignup(req(), res, { id: "u" });
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
    markMetaSignup(req("cookie_consent_marketing=denied"), res, { id: "u" });
    expect(res.cookies.get("meta_evt")).toBeUndefined();
  });
});
