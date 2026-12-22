// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import WebMcpTools from "./WebMcpTools";

const define = (target: object, key: string, value: unknown) => Object.defineProperty(target, key, { value, configurable: true });

afterEach(() => {
  Reflect.deleteProperty(navigator, "modelContext");
  Reflect.deleteProperty(window, "toolManager");
  vi.unstubAllGlobals();
});

describe("WebMcpTools", () => {
  it("does nothing without the API", () => {
    expect(() => render(<WebMcpTools />)).not.toThrow();
  });

  it("registers every tool on each API present, survives a refusal, and unregisters on unmount", async () => {
    const registerTool = vi.fn();
    define(navigator, "modelContext", { registerTool });
    define(window, "toolManager", { registerTool: vi.fn().mockRejectedValue(new Error("duplicate")) });
    const { unmount } = render(<WebMcpTools />);
    expect(registerTool.mock.calls.map(([t]) => t.name)).toEqual(AGENT_TOOLS.map((t) => t.name));
    const [tool, { signal }] = registerTool.mock.calls[0];
    expect(tool).toMatchObject({ description: expect.any(String), inputSchema: { type: "object" }, naturalLanguageProperties: { outputSchema: { type: "object" } } });
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("runs a tool through /mcp", async () => {
    const registerTool = vi.fn();
    define(navigator, "modelContext", { registerTool });
    const fetchMock = vi.fn().mockResolvedValue({ json: async () => ({ result: { content: [] } }) });
    vi.stubGlobal("fetch", fetchMock);
    render(<WebMcpTools />);
    await expect(registerTool.mock.calls[0][0].execute({ query: "x" })).resolves.toEqual({ content: [] });
    expect(fetchMock.mock.calls[0][0]).toBe("/mcp");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).params).toEqual({ name: "search_site", arguments: { query: "x" } });
  });
});
