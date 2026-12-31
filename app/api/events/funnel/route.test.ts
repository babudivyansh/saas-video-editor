import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = vi.fn(async (): Promise<{ userId: string } | null> => ({ userId: "u1" }));
vi.mock("@/lib/auth", () => ({ getAuthUser: () => auth() }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
const recordUserEvent = vi.fn(async () => {});
const recordFunnelEvent = vi.fn(async () => {});
vi.mock("@/lib/user-events", () => ({
  recordUserEvent, recordFunnelEvent, REFUSAL_PLACES: ["home", "autoclip", "link", "assistant"],
}));

const { POST } = await import("./route");
const post = (body: unknown) =>
  (POST as unknown as (r: NextRequest) => Promise<Response>)(
    new NextRequest("http://localhost/api/events/funnel", { method: "POST", body: JSON.stringify(body) }),
  );

beforeEach(() => vi.clearAllMocks());

describe("POST /api/events/funnel: source_refused", () => {
  it("records why and where a video was refused", async () => {
    const res = await post({ type: "source_refused", reason: "short", where: "home", sec: 30 });
    expect(res.status).toBe(204);
    expect(recordUserEvent).toHaveBeenCalledWith("u1", "source_refused", { reason: "short", where: "home", sec: 30 });
    expect(recordFunnelEvent).not.toHaveBeenCalled();
  });

  it("drops anything beyond the reason, such as a file name, and refuses unknown values", async () => {
    await post({ type: "source_refused", reason: "type", where: "home", name: "private.pdf" });
    expect(recordUserEvent).toHaveBeenCalledWith("u1", "source_refused", { reason: "type", where: "home", sec: undefined });
    expect((await post({ type: "source_refused", reason: "nope", where: "home" })).status).toBe(400);
  });

  it("needs a signed-in user", async () => {
    auth.mockResolvedValueOnce(null);
    expect((await post({ type: "source_refused", reason: "short", where: "home" })).status).toBe(401);
  });
});
