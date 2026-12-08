import { describe, expect, it, vi } from "vitest";

// ANL-T1: the admin's web vs Android split.

const rows = (web: number, android: number) => [
  { client: "web", _count: { _all: web } },
  ...(android ? [{ client: "android", _count: { _all: android } }] : []),
];
vi.mock("@/lib/prisma", () => ({
  prisma: {
    loginEvent: { groupBy: vi.fn(async () => rows(40, 10)) },
    project: { groupBy: vi.fn(async () => rows(12, 3)) },
    generation: { groupBy: vi.fn(async () => rows(90, 0)) },
    userEvent: { groupBy: vi.fn(async () => rows(5, 5)) },
  },
}));
vi.mock("@/lib/currency", () => ({ inrPerUsd: vi.fn(async () => 85) }));

const { clientSplit } = await import("./metrics");

describe("clientSplit", () => {
  it("counts each table by client over the range", async () => {
    expect(await clientSplit(new Date("2026-12-01"))).toEqual([
      { name: "Sign-ins", web: 40, android: 10 },
      { name: "Projects", web: 12, android: 3 },
      { name: "AI jobs", web: 90, android: 0 },
      { name: "Activity events", web: 5, android: 5 },
    ]);
  });
});
