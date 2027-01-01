// /api/cron-tick — the per-minute scheduler for hosts without cron.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const claims = new Set<string>();
const store = new Map<string, string>();
const env: Record<string, string | undefined> = {
  NEXT_PUBLIC_APP_URL: "https://clipiro.test",
  CRON_SECRET: "cron-s",
  SOCIAL_REFRESH_SECRET: "social-s",
  ASSET_CLEANUP_SECRET: "asset-s",
};

vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/redis", () => ({
  redis: {
    setNx: vi.fn(async (k: string) => (claims.has(k) ? false : (claims.add(k), true))),
    set: vi.fn(async () => {}),
    get: vi.fn(async (k: string) => store.get(k) ?? null),
  },
}));
// Run after() callbacks inline so the dispatched jobs are observable.
const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => { pending.push(fn()); },
}));

// Every cron route handler, as one recorder: the tick runs jobs in-process.
const jobMock = vi.fn(async (_req: NextRequest) => new Response("{}", { status: 200 }));
vi.mock("@/lib/cron-routes", async () => {
  const { KNOWN_CRON_NAMES } = await import("@/lib/cron-tracking");
  return {
    CRON_ROUTES: Object.fromEntries(KNOWN_CRON_NAMES.map((n) => [n, async () => ({ GET: (req: NextRequest) => jobMock(req) })])),
  };
});
const { GET } = await import("./route");

const tick = (authz: string | null = "Bearer cron-s") =>
  GET(new NextRequest("https://clipiro.test/api/cron-tick", { headers: authz ? { authorization: authz } : {} }));
const called = () => jobMock.mock.calls.map(([req]) => ({
  path: req.nextUrl.pathname + req.nextUrl.search,
  auth: req.headers.get("authorization"),
}));

beforeEach(() => {
  claims.clear();
  store.clear();
  pending.length = 0;
  jobMock.mockClear();
  env.ASSET_CLEANUP_SECRET = "asset-s";
});
afterEach(() => {
  vi.useRealTimers();
});

async function tickAt(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${iso}:20Z`));
  const res = await tick();
  await Promise.all(pending);
  return res;
}

describe("GET /api/cron-tick", () => {
  it("rejects a missing or wrong secret and runs nothing", async () => {
    expect((await tick(null)).status).toBe(401);
    expect((await tick("Bearer nope")).status).toBe(401);
    expect(jobMock).not.toHaveBeenCalled();
  });

  it("accepts X-Cron-Secret, which is what arrives on hosts that strip Authorization", async () => {
    const res = await GET(new NextRequest("https://clipiro.test/api/cron-tick", { headers: { "x-cron-secret": "cron-s" } }));
    expect(res.status).toBe(200);
  });

  it("runs exactly the jobs due this minute, each with its own route's secret", async () => {
    const res = await tickAt("2026-09-30T03:00");
    expect(res.status).toBe(200);
    const paths = called().map((c) => c.path).sort();
    expect(paths).toEqual([
      "/api/cron/asset-cleanup",
      "/api/cron/clip-publish",
      "/api/cron/dub-sweep",
      "/api/cron/email-campaigns",
      "/api/cron/email-maintenance",
      "/api/cron/refill-credits",
      "/api/cron/social-refresh",
      "/api/cron/social-refresh?job=scores",
      "/api/cron/stale-clip-sweep",
      "/api/cron/video-studio-sweep",
    ]);
    const auth = Object.fromEntries(called().map((c) => [c.path, c.auth]));
    expect(auth["/api/cron/refill-credits"]).toBe("Bearer cron-s");
    expect(auth["/api/cron/social-refresh"]).toBe("Bearer social-s");
    expect(auth["/api/cron/asset-cleanup"]).toBe("Bearer asset-s");
  });

  it("never runs a job twice for the same slot (duplicate or retried tick)", async () => {
    await tickAt("2026-09-30T03:00");
    const first = jobMock.mock.calls.length;
    jobMock.mockClear();
    await tickAt("2026-09-30T03:00");
    expect(first).toBeGreaterThan(0);
    expect(jobMock).not.toHaveBeenCalled();
  });

  it("catches up a daily job whose minute the scheduler skipped", async () => {
    // Nothing called at 03:00; the next tick lands at 03:03.
    await tickAt("2026-09-30T03:03");
    expect(called().map((c) => c.path)).toContain("/api/cron/refill-credits");
  });

  it("collapses several missed runs of a frequent job into one call", async () => {
    await tickAt("2026-09-30T10:05"); // window 10:01–10:05: dub-sweep was due at :02 and :04
    expect(called().filter((c) => c.path === "/api/cron/dub-sweep")).toHaveLength(1);
  });

  it("skips (and reports) a job whose secret isn't configured instead of sending an empty bearer", async () => {
    env.ASSET_CLEANUP_SECRET = undefined;
    const res = await tickAt("2026-09-30T10:15");
    const body = await res.json();
    expect(body.missingSecret).toContain("/api/cron/asset-cleanup");
    expect(called().map((c) => c.path)).not.toContain("/api/cron/asset-cleanup");
    expect(called().map((c) => c.path)).toContain("/api/cron/stale-clip-sweep");
  });

  it("skips a job paused from /admin/ops, and still claims its slot so resuming doesn't replay it", async () => {
    store.set("cron:paused:/api/cron/dub-sweep", JSON.stringify({ by: "admin1", at: "2026-09-30T09:00:00Z" }));
    const res = await tickAt("2026-09-30T10:02");
    expect((await res.json()).paused).toEqual(["/api/cron/dub-sweep"]);
    expect(called().map((c) => c.path)).not.toContain("/api/cron/dub-sweep");
    store.clear();
    jobMock.mockClear();
    await tickAt("2026-09-30T10:02");
    expect(jobMock).not.toHaveBeenCalled();
  });
});
