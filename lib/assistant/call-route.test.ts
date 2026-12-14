import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const gate = vi.hoisted(() => vi.fn<(req: unknown, id: string) => Promise<Response | null>>(async () => null));
vi.mock("@/lib/feature-maintenance", () => ({ featureMaintenanceGate: gate }));
const { callRoute } = await import("./call-route");

const from = () =>
  new NextRequest("https://clipiro.com/api/assistant/actions/a1/confirm", {
    method: "POST",
    headers: { cookie: "session=abc", origin: "https://clipiro.com", "sec-fetch-site": "same-origin", "x-forwarded-for": "1.2.3.4", "content-length": "2" },
    body: "{}",
  });

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue(null);
});

describe("callRoute", () => {
  it("calls the route as the same signed-in person", async () => {
    const route = vi.fn(async (req: NextRequest, ctx?: { params: Promise<{ id: string }> }) =>
      NextResponse.json({ session: req.cookies.get("session")?.value, origin: req.headers.get("origin"), ip: req.headers.get("x-forwarded-for"), path: req.nextUrl.pathname, body: await req.json(), id: (await ctx!.params).id }, { status: 201 }),
    );
    expect(await callRoute(route, from(), { path: "/api/projects/p1", method: "PATCH", body: { title: "New" }, params: { id: "p1" } })).toEqual({
      status: 201,
      json: { session: "abc", origin: "https://clipiro.com", ip: "1.2.3.4", path: "/api/projects/p1", body: { title: "New" }, id: "p1" },
    });
  });

  it("is refused by the route's maintenance switch before anything runs", async () => {
    gate.mockResolvedValue(NextResponse.json({ error: "Under maintenance." }, { status: 503 }));
    const route = vi.fn();
    expect(await callRoute(route, from(), { path: "/api/generate/auto-clip", body: {} })).toEqual({ status: 503, json: { error: "Under maintenance." } });
    expect(gate).toHaveBeenCalledWith(expect.anything(), "auto-clip");
    expect(route).not.toHaveBeenCalled();
  });

  it("leaves reads open, and survives an answer that isn't JSON", async () => {
    gate.mockResolvedValue(NextResponse.json({}, { status: 503 }));
    const route = vi.fn(async (req: NextRequest) => new Response(req.nextUrl.search, { status: 200 }));
    expect(await callRoute(route, from(), { path: "/api/generate/auto-clip", method: "GET", search: { a: "1" } })).toEqual({ status: 200, json: {} });
    expect(route.mock.calls[0]![0].nextUrl.search).toBe("?a=1");
  });
});
