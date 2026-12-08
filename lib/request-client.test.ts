import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// ANL-T1: what the app makes is stamped "android"; everything else "web".

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => ({ userId: "u1", email: "m@x.co", sessionId: "s1" })), convertToMobileSession: vi.fn(), verifyToken: vi.fn() }));

const { clientOfRequest, currentClient, runAsClient } = await import("./request-client");
const { withMobileAuth } = await import("./mobile/http");

describe("request client", () => {
  it("is web outside an app request, and android inside one, across awaits", async () => {
    expect(currentClient()).toBe("web");
    const seen = await runAsClient("android", async () => {
      await new Promise((r) => setTimeout(r, 1));
      return currentClient();
    });
    expect(seen).toBe("android");
    expect(currentClient()).toBe("web");
  });

  it("is android for every signed-in app request", async () => {
    let seen = "";
    const handler = withMobileAuth(async () => {
      seen = currentClient();
      return new Response("ok");
    });
    await handler(new NextRequest("http://localhost/api/mobile/v1/me", { headers: { authorization: "Bearer a" } }));
    expect(seen).toBe("android");
  });

  it("reads the app's user agent where there's no scope (sign-in)", () => {
    const req = (ua: string) => new NextRequest("http://localhost/api/auth/login", { headers: { "user-agent": ua } });
    expect(clientOfRequest(req("Clipiro/1.3.0 (Android 15; Pixel 8)"))).toBe("android");
    expect(clientOfRequest(req("Mozilla/5.0 (Linux; Android 15) Chrome/131"))).toBe("web");
  });
});
