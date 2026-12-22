import { beforeEach, describe, expect, it, vi } from "vitest";

const getPublicPlans = vi.fn();
vi.mock("@/lib/plans/public", () => ({ getPublicPlans: () => getPublicPlans() }));

const { handleMcpMessage } = await import("./mcp");
const { AGENT_TOOLS } = await import("./tools");
const { runAgentTool } = await import("./run-tool");
const { buildServerCard, buildWellKnownServerCard, MODERN_PROTOCOL_VERSION } = await import("./server-info");

type Reply = { status: number; body: { result?: Record<string, any>; error?: { code: number; data?: any } } | null }; // eslint-disable-line @typescript-eslint/no-explicit-any

const legacy = (method: string, params?: object) =>
  handleMcpMessage({ jsonrpc: "2.0", id: 1, method, params }, new Headers({ "MCP-Protocol-Version": "2025-11-25" })) as Promise<Reply>;

const modern = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  handleMcpMessage(
    { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION } } },
    new Headers({ "MCP-Protocol-Version": MODERN_PROTOCOL_VERSION, "Mcp-Method": method, ...(params.name ? { "Mcp-Name": String(params.name) } : {}), ...headers }),
  ) as Promise<Reply>;

beforeEach(() => {
  getPublicPlans.mockReset().mockResolvedValue([
    { slug: "creator_monthly", name: "Creator Monthly", kind: "subscription", tier: "creator", priceInPaise: 99900, usdPriceInCents: 1500, intervalMonths: 1, monthlyMinutes: 200, monthlyCredits: 50, minutes: 0, credits: 50 },
    { slug: "minutes_100", name: "100 Clip Minutes", kind: "minute_pack", tier: null, priceInPaise: 79900, usdPriceInCents: 1200, intervalMonths: 0, monthlyMinutes: 0, monthlyCredits: 0, minutes: 100, credits: 0 },
  ]);
});

describe("MCP, initialize-based versions", () => {
  it("agrees on a version it knows and never offers the handshake-free one", async () => {
    const init = (v: string) => handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: v } }, new Headers()) as Promise<Reply>;
    expect((await init("2025-06-18")).body?.result?.protocolVersion).toBe("2025-06-18");
    expect((await init("1999-01-01")).body?.result?.protocolVersion).toBe("2025-11-25");
    expect((await init(MODERN_PROTOCOL_VERSION)).body?.result?.protocolVersion).toBe("2025-11-25");
  });

  it("accepts a notification with an empty 202", async () => {
    expect(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, new Headers())).toEqual({ status: 202, body: null });
  });

  it("lists the tools and calls each one", async () => {
    const { tools } = (await legacy("tools/list")).body!.result!;
    expect(tools.map((t: { name: string }) => t.name)).toEqual(AGENT_TOOLS.map((t) => t.name));
    for (const { name } of AGENT_TOOLS) {
      const { result } = (await legacy("tools/call", { name, arguments: name === "search_site" ? { query: "captions" } : {} })).body!;
      expect(result, name).toMatchObject({ isError: false });
      expect(JSON.parse(result!.content[0].text)).toEqual(result!.structuredContent);
    }
  });

  it("reports bad input as a tool error and hides internal ones", async () => {
    expect((await legacy("tools/call", { name: "search_site", arguments: {} })).body!.result).toMatchObject({ isError: true });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    getPublicPlans.mockRejectedValue(new Error("db password hunter2"));
    const failed = (await legacy("tools/call", { name: "get_pricing" })).body!.result!;
    expect(failed.isError).toBe(true);
    expect(failed.content[0].text).not.toContain("hunter2");
    log.mockRestore();
  });

  it("rejects malformed messages, unknown methods, tools and versions", async () => {
    expect((await handleMcpMessage([], new Headers())).status).toBe(400);
    expect((await legacy("resources/list")).body!.error!.code).toBe(-32601);
    expect((await legacy("tools/call", { name: "nope" })).body!.error!.code).toBe(-32602);
    const bad = (await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, new Headers({ "MCP-Protocol-Version": "1999-01-01" }))) as Reply;
    expect(bad.status).toBe(400);
    expect(bad.body!.error).toMatchObject({ code: -32022, data: { requested: "1999-01-01" } });
  });
});

describe("MCP 2026-07-28", () => {
  it("answers server/discover and marks results complete and cacheable", async () => {
    const { status, body } = await modern("server/discover");
    expect(status).toBe(200);
    expect(body!.result).toMatchObject({ resultType: "complete", capabilities: { tools: {} }, cacheScope: "public" });
    expect(body!.result!.supportedVersions).toContain(MODERN_PROTOCOL_VERSION);
  });

  it("calls a tool, decoding a base64 Mcp-Name", async () => {
    const encoded = `=?base64?${Buffer.from("list_tools").toString("base64")}?=`;
    expect((await modern("tools/call", { name: "list_tools" }, { "Mcp-Name": encoded })).body!.result).toMatchObject({ resultType: "complete", isError: false });
  });

  it("rejects headers that disagree with the body, and 404s unknown methods", async () => {
    const mismatch = await modern("tools/call", { name: "list_tools" }, { "Mcp-Name": "get_pricing" });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body!.error!.code).toBe(-32020);
    expect((await modern("resources/list")).status).toBe(404);
  });
});

describe("tools", () => {
  it("puts the page about the query first", async () => {
    const { results } = (await runAgentTool("search_site", { query: "how do I remove subtitles? subtitle remover" })) as { results: { url: string }[] };
    expect(results[0].url).toBe("https://clipiro.com/tools/subtitle-remover");
  });

  it("filters by category and refuses an unknown one", async () => {
    const { tools } = (await runAgentTool("list_tools", { category: "free" })) as { tools: { category: string }[] };
    expect(new Set(tools.map((t) => t.category))).toEqual(new Set(["Free Tools"]));
    await expect(runAgentTool("list_tools", { category: "x" })).rejects.toThrow(/must be one of/);
  });

  it("splits subscriptions from top-ups, in rupees and dollars", async () => {
    expect(await runAgentTool("get_pricing", {})).toMatchObject({
      subscriptions: [{ name: "Creator", priceInr: 999, priceUsd: 15, clipMinutesPerMonth: 200 }],
      topUps: [{ name: "100 Clip Minutes", priceInr: 799, clipMinutes: 100 }],
    });
  });
});

describe("server cards", () => {
  it("point at the real endpoint and list the real tools", () => {
    expect(buildServerCard()).toMatchObject({ name: "com.clipiro/site", remotes: [{ url: "https://clipiro.com/mcp" }] });
    const card = buildWellKnownServerCard();
    expect(card).toMatchObject({ version: "1.0.0", transport: { endpoint: "/mcp" }, capabilities: { tools: {} } });
    expect(card.tools).toHaveLength(AGENT_TOOLS.length);
  });
});
