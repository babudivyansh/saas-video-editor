// P0-4 regression coverage: an unauthenticated hit on a protected page must
// preserve a safe "next" destination through the /login redirect, and must
// never honor an unsafe (external/protocol-relative) one. Only the redirect
// branch is exercised here — rate limiting, maintenance mode, and the
// affiliate/attribution cookie logic (all in unrelated branches of proxy())
// are out of scope for this test.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let sessionValid = false;
vi.mock("@/lib/auth", () => ({
  SESSION_COOKIE_NAME: "session",
  verifyToken: vi.fn(() => {
    if (!sessionValid) throw new Error("invalid token");
    return { userId: "u1" };
  }),
}));

vi.mock("@/lib/api-public-routes", () => ({ isPublicApiRoute: () => false }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => ({ allowed: true })) }));
vi.mock("@/lib/marketing-attribution", () => ({
  ATTRIBUTION_COOKIE: "clipiro_attr",
  FIRST_TOUCH_COOKIE: "first_touch",
  attributionFromParams: () => null,
  buildFirstTouchCookie: () => "direct|/",
  isAssetPath: () => false,
}));
vi.mock("@/lib/csp", () => ({ buildCsp: () => "default-src 'self'" }));
vi.mock("@/lib/flags", () => ({ getMaintenanceModeCached: async () => ({ on: false }) }));
// Per-feature maintenance: features in this set are switched off; `featureAdmin`
// stands in for requireAdmin.
const featuresOff = new Set<string>();
let featureAdmin = false;
vi.mock("@/lib/feature-maintenance", async () => {
  const { NextResponse } = await import("next/server");
  return {
    featureMaintenanceGate: async (_req: unknown, id: string) =>
      featuresOff.has(id) && !featureAdmin
        ? NextResponse.json({ error: "Under maintenance. Please check after some time.", maintenance: true, feature: id }, { status: 503 })
        : null,
    shouldShowFeatureMaintenance: async (_req: unknown, id: string) => featuresOff.has(id) && !featureAdmin,
  };
});

const { proxy } = await import("./proxy");

function makeRequest(url: string, cookie?: string) {
  const headers = new Headers();
  if (cookie) headers.set("cookie", `session=${cookie}`);
  return new NextRequest(url, { headers });
}

describe("proxy() — www host", () => {
  it("301s www.clipiro.com to the apex, keeping path and query", async () => {
    const res = await proxy(makeRequest("https://www.clipiro.com/tools/auto-clip?ref=abc"));
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://clipiro.com/tools/auto-clip?ref=abc");
  });

  it("uses 308 for a non-GET so the method survives", async () => {
    const res = await proxy(new NextRequest("https://www.clipiro.com/api/contact", { method: "POST" }));
    expect(res.status).toBe(308);
  });

  it("leaves the apex alone", async () => {
    const res = await proxy(makeRequest("https://clipiro.com/pricing"));
    expect(res.status).not.toBe(301);
  });
});

describe("proxy() — protected-page auth redirect", () => {
  beforeEach(() => {
    sessionValid = false;
  });

  it("preserves an editor deep link's projectId through the login redirect", async () => {
    const req = makeRequest("https://clipiro.com/dashboard/editor?projectId=31080d99-b658-4387-b488-5c9c531592e3");
    const res = await proxy(req);
    expect(res.status).toBe(307);
    const location = res.headers.get("location")!;
    expect(location).toContain("/login");
    expect(location).toContain(encodeURIComponent("/dashboard/editor?projectId=31080d99-b658-4387-b488-5c9c531592e3"));
  });

  it("preserves a billing deep link through the login redirect", async () => {
    const req = makeRequest("https://clipiro.com/dashboard?billing=1");
    const res = await proxy(req);
    const location = res.headers.get("location")!;
    expect(location).toContain("/login");
    expect(location).toContain(encodeURIComponent("/dashboard?billing=1"));
  });

  it("preserves the existing marketing-page detour for a bare tool path with no query string (unrelated UX feature, must not regress)", async () => {
    const req = makeRequest("https://clipiro.com/dashboard/editor");
    const res = await proxy(req);
    const location = res.headers.get("location")!;
    expect(location).toContain("/tools/video-editor");
    expect(location).not.toContain("/login");
  });

  it("a bare non-tool gated path (e.g. /dashboard root) falls through to /login, next pointing back at itself", async () => {
    const req = makeRequest("https://clipiro.com/dashboard");
    const res = await proxy(req);
    const location = res.headers.get("location")!;
    expect(location).toContain("/login");
    expect(location).toContain(encodeURIComponent("/dashboard"));
  });

  it("does not redirect at all once authenticated", async () => {
    sessionValid = true;
    const req = makeRequest("https://clipiro.com/dashboard/editor?projectId=abc", "valid-token");
    const res = await proxy(req);
    expect(res.status).not.toBe(307);
  });

  it("never forwards a malicious external next value as a real redirect target's next param", async () => {
    // Even if something upstream tried to smuggle one in as part of the path,
    // the ONLY next value proxy.ts ever builds itself is the current
    // same-origin pathname+search — but assert the invariant directly via the
    // shared validator it uses, since that's the actual security boundary.
    const { getSafeNextPath } = await import("@/lib/safe-redirect");
    expect(getSafeNextPath("https://evil.com/phish")).toBeNull();
    expect(getSafeNextPath("//evil.com")).toBeNull();
  });
});

describe("proxy() — API auth gate", () => {
  beforeEach(() => {
    sessionValid = true;
  });
  const bearer = (url: string, token = "jwt") => new NextRequest(url, { headers: { authorization: `Bearer ${token}` } });

  it("lets an API call through on a Bearer token alone (the Android app has no cookie)", async () => {
    expect((await proxy(bearer("https://clipiro.com/api/mobile/v1/me"))).status).toBe(200);
  });

  it("still 401s an API call with neither cookie nor a valid Bearer", async () => {
    expect((await proxy(makeRequest("https://clipiro.com/api/projects"))).status).toBe(401);
    sessionValid = false;
    expect((await proxy(bearer("https://clipiro.com/api/projects", "forged"))).status).toBe(401);
  });

  it("doesn't let a Bearer header open a page (pages read only the cookie)", async () => {
    const res = await proxy(bearer("https://clipiro.com/dashboard"));
    expect(res.status).toBe(307);
  });
});

describe("proxy() — CSP", () => {
  it("sends the enforcing header, not Report-Only, on pages, redirects and API responses", async () => {
    for (const res of [
      await proxy(makeRequest("https://clipiro.com/pricing")),
      await proxy(makeRequest("https://clipiro.com/dashboard")),
      await proxy(makeRequest("https://clipiro.com/api/projects")),
    ]) {
      expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
      expect(res.headers.get("content-security-policy-report-only")).toBeNull();
    }
  });
});

describe("proxy() — admin console on its own host (ADMIN_ORIGIN)", () => {
  const ADMIN = "https://admin.clipiro.com";
  beforeEach(() => {
    sessionValid = false;
    process.env.ADMIN_ORIGIN = ADMIN;
    process.env.NEXT_PUBLIC_APP_URL = "https://clipiro.com";
  });
  afterEach(() => {
    delete process.env.ADMIN_ORIGIN;
  });

  it("sends main-site /admin pages to the admin host, path and query intact", async () => {
    const res = await proxy(makeRequest("https://clipiro.com/admin/users?q=ann"));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`${ADMIN}/admin/users?q=ann`);
  });

  it("refuses /api/admin on the main site, even with a valid session", async () => {
    sessionValid = true;
    const res = await proxy(makeRequest("https://clipiro.com/api/admin/users", "valid-token"));
    expect(res.status).toBe(404);
  });

  it("serves /api/admin on the admin host", async () => {
    sessionValid = true;
    const res = await proxy(makeRequest(`${ADMIN}/api/admin/users`, "valid-token"));
    expect(res.status).toBe(200);
  });

  it("opens the console from the subdomain root", async () => {
    sessionValid = true;
    const res = await proxy(makeRequest(`${ADMIN}/`, "valid-token"));
    expect(res.headers.get("location")).toBe(`${ADMIN}/admin`);
  });

  it("sends a signed-out visitor to the admin host's own /login, keeping where they were going", async () => {
    const res = await proxy(makeRequest(`${ADMIN}/admin/ops`));
    const location = new URL(res.headers.get("location")!);
    expect(location.origin).toBe(ADMIN);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/admin/ops");
  });

  it("serves /login on the admin host, noindex, and lands a signed-in admin on /admin", async () => {
    const signedOut = await proxy(makeRequest(`${ADMIN}/login?next=%2Fadmin`));
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    sessionValid = true;
    expect((await proxy(makeRequest(`${ADMIN}/login`, "valid-token"))).headers.get("location")).toBe(`${ADMIN}/admin`);
    expect((await proxy(makeRequest(`${ADMIN}/dashboard`, "valid-token"))).headers.get("location")).toBe(`${ADMIN}/admin`);
  });

  it("hands every other page on the admin host back to the main site", async () => {
    const res = await proxy(makeRequest(`${ADMIN}/pricing?plan=pro`));
    expect(res.headers.get("location")).toBe("https://clipiro.com/pricing?plan=pro");
  });

  it("still serves public files on the admin host", async () => {
    expect((await proxy(makeRequest(`${ADMIN}/robots.txt`))).status).toBe(200);
  });

  it("changes nothing when ADMIN_ORIGIN is unset", async () => {
    delete process.env.ADMIN_ORIGIN;
    sessionValid = true;
    expect((await proxy(makeRequest("https://clipiro.com/admin/users", "valid-token"))).status).toBe(200);
    expect((await proxy(makeRequest("https://clipiro.com/api/admin/users", "valid-token"))).status).toBe(200);
  });
});

describe("proxy() — per-feature maintenance", () => {
  beforeEach(() => {
    sessionValid = true;
    featureAdmin = false;
    featuresOff.clear();
  });
  const call = (url: string, method = "GET") => new NextRequest(url, { method, headers: { cookie: "session=valid-token" } });

  it("shows a switched-off feature's page as the maintenance state, keeping the URL", async () => {
    featuresOff.add("ai-voiceover");
    const res = await proxy(call("https://clipiro.com/dashboard/tools/voiceover"));
    expect(res.headers.get("location")).toBeNull();
    const rewrite = new URL(res.headers.get("x-middleware-rewrite")!);
    expect(rewrite.pathname).toBe("/dashboard/maintenance");
    expect(rewrite.searchParams.get("feature")).toBe("ai-voiceover");
  });

  it("refuses new work on the feature's API with a 503, but keeps reads open", async () => {
    featuresOff.add("ai-voiceover");
    const post = await proxy(call("https://clipiro.com/api/tools/voiceover", "POST"));
    expect(post.status).toBe(503);
    expect(await post.json()).toMatchObject({ error: "Under maintenance. Please check after some time.", feature: "ai-voiceover" });
    expect((await proxy(call("https://clipiro.com/api/tools/voiceover"))).status).toBe(200);
  });

  it("leaves other features and admins alone", async () => {
    featuresOff.add("ai-voiceover");
    expect((await proxy(call("https://clipiro.com/api/tools/image-generator", "POST"))).status).toBe(200);
    expect((await proxy(call("https://clipiro.com/dashboard/tools/image-generator"))).headers.get("x-middleware-rewrite")).toBeNull();
    featureAdmin = true;
    expect((await proxy(call("https://clipiro.com/api/tools/voiceover", "POST"))).status).toBe(200);
    expect((await proxy(call("https://clipiro.com/dashboard/tools/voiceover"))).headers.get("x-middleware-rewrite")).toBeNull();
  });
});

// Marketing pages link into the app through /register?next=<app path>
// (lib/safe-redirect.ts signupHref), because a bare app path sends a signed-out
// visitor back to the tool's public page (the /tools/* button loop, 2026-12).
describe("proxy() — signed-in visitor on /register or /login with next", () => {
  beforeEach(() => {
    sessionValid = true;
  });
  afterEach(() => {
    sessionValid = false;
  });

  it("goes straight to a safe next path", async () => {
    const res = await proxy(makeRequest("https://clipiro.com/register?next=%2Fdashboard%2Ftools%2Ffree%2Faudio-balancer", "valid-token"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/dashboard/tools/free/audio-balancer");
  });

  it("honours next on /login too", async () => {
    const res = await proxy(makeRequest("https://clipiro.com/login?next=%2Fdashboard%2Fcreate%2Fauto-clip", "valid-token"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/dashboard/create/auto-clip");
  });

  it("ignores an unsafe next and lands on /dashboard", async () => {
    const res = await proxy(makeRequest("https://clipiro.com/register?next=%2F%2Fevil.com", "valid-token"));
    const loc = new URL(res.headers.get("location")!);
    expect(loc.host).toBe("clipiro.com");
    expect(loc.pathname).toBe("/dashboard");
  });

  it("keeps sending the signed-in home page to /dashboard", async () => {
    const res = await proxy(makeRequest("https://clipiro.com/?next=%2Fdashboard%2Feditor", "valid-token"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/dashboard");
  });
});

describe("proxy() — homepage as Markdown", () => {
  const get = (path: string, accept: string) => proxy(new NextRequest(`https://clipiro.com${path}`, { headers: { accept } }));

  it("rewrites / to /index.md only when the client prefers Markdown", async () => {
    expect((await get("/", "text/markdown, text/plain;q=0.5")).headers.get("x-middleware-rewrite")).toBe("https://clipiro.com/index.md");
    expect((await get("/", "text/html,*/*;q=0.8")).headers.get("x-middleware-rewrite")).toBeNull();
    expect((await get("/pricing", "text/markdown")).headers.get("x-middleware-rewrite")).toBeNull();
  });
});
