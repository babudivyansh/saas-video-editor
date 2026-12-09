import { describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// AUTH-011: the app sets the new password through the web's reset.

const web = vi.fn();
vi.mock("@/app/api/auth/reset-password/route", () => ({ POST: web }));
const { POST } = await import("./route");
const req = (body: unknown) => new NextRequest("http://localhost/api/mobile/v1/auth/reset-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("POST /auth/reset-password", () => {
  it("hands the token and password to the web, answering ok", async () => {
    web.mockResolvedValue(NextResponse.json({ success: true }));
    expect(await (await POST(req({ token: "tok-12345678", password: "N3w-passw0rd!" }))).json()).toEqual({ ok: true });
    expect(await (web.mock.calls[0]![0] as NextRequest).json()).toEqual({ token: "tok-12345678", password: "N3w-passw0rd!" });
  });

  it("checks the password first, and passes an expired link's message on", async () => {
    expect((await POST(req({ token: "tok-12345678", password: "x" }))).status).toBe(400);
    expect(web).toHaveBeenCalledTimes(1);
    web.mockResolvedValue(NextResponse.json({ error: "This reset link has expired or is invalid. Please request a new one." }, { status: 400 }));
    const res = await POST(req({ token: "tok-87654321", password: "N3w-passw0rd!" }));
    expect([res.status, (await res.json()).error]).toEqual([400, "This reset link has expired or is invalid. Please request a new one."]);
  });
});
