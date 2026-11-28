import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let authUser: { userId: string } | null = { userId: "u1" };
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(async () => authUser), getUserTier: vi.fn(async () => "free") }));
vi.mock("@/lib/env", () => ({ env: { GEMINI_API_KEY: "k" } }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/with-rate-limit", () => ({ withRateLimit: (h: unknown) => h }));
const takeFairUse = vi.fn(async (..._a: unknown[]): Promise<{ allowed: boolean; message?: string }> => ({ allowed: true }));
vi.mock("@/lib/fair-use", () => ({ takeFairUse: (...a: unknown[]) => takeFairUse(...a) }));
const generateContent = vi.fn();
vi.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel = () => ({ generateContent });
  },
}));

const { POST } = await import("./route");
const req = (body: unknown) =>
  new NextRequest("http://localhost/api/editor/ai/copilot", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

describe("POST /api/editor/ai/copilot", () => {
  beforeEach(() => {
    authUser = { userId: "u1" };
    generateContent.mockReset();
    takeFairUse.mockClear();
  });

  it("401s when signed out", async () => {
    authUser = null;
    expect((await POST(req({ request: "make it warm" }))).status).toBe(401);
  });

  it("returns only validated actions from the model's answer", async () => {
    generateContent.mockResolvedValue({
      response: { text: () => '[{"action":"setFilterAll","filter":"warm"},{"action":"deleteEverything"}]', candidates: [{ finishReason: "STOP" }] },
    });
    const res = await POST(req({ request: "make it warm", summary: "{}" }));
    expect(res.status).toBe(200);
    expect((await res.json()).plan).toEqual([{ action: "setFilterAll", filter: "warm" }]);
  });

  it("429s past the daily AI allowance without calling the model", async () => {
    takeFairUse.mockResolvedValueOnce({ allowed: false, message: "Daily limit reached" });
    expect((await POST(req({ request: "make it warm" }))).status).toBe(429);
    expect(generateContent).not.toHaveBeenCalled();
  });
});
