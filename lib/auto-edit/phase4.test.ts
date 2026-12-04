import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(), set: vi.fn() } }));
import { MIN_POSTS_TO_RANK, rankTemplates, topTemplates, viewsOf } from "./ranking";
import { resolvePostCopy } from "./plan";
import { bulkAllowed, BULK_MAX_VIDEOS } from "./billing";

describe("template reach ranking", () => {
  it("reads the best reach number a provider gave", () => {
    expect(viewsOf({ views: 1200, reach: 900 })).toBe(1200);
    expect(viewsOf({ plays: 40 })).toBe(40);
    expect(viewsOf({ reach: 7 })).toBe(7);
    expect(viewsOf({ views: "lots" })).toBeNull();
    expect(viewsOf(null)).toBeNull();
  });

  it("ranks by median views, so one viral post can't carry a template", () => {
    const posts = [
      ...[100, 120, 90, 110, 100].map((views) => ({ templateId: "listicle", views })),
      ...[5, 6, 4, 50_000, 5].map((views) => ({ templateId: "meme-edit", views })),
      ...[300, 280, 320].map((views) => ({ templateId: "story-time", views })),
    ];
    const ranked = rankTemplates(posts);
    expect(ranked.map((r) => r.templateId)).toEqual(["story-time", "listicle", "meme-edit"]);
    expect(ranked.find((r) => r.templateId === "meme-edit")!.medianViews).toBe(5);
    // Story Time has the best median but too few posts to be called proven.
    expect(MIN_POSTS_TO_RANK).toBe(5);
    expect(topTemplates(ranked)).toEqual(["listicle", "meme-edit"]);
  });

  it("nothing is a top performer without data", () => {
    expect(topTemplates(rankTemplates([]))).toEqual([]);
  });
});

describe("post copy from the planner", () => {
  it("cleans the caption and keeps up to 8 unique plain hashtags", () => {
    const copy = resolvePostCopy([{
      type: "post",
      caption: "  Three apps that   save me two hours a day\u0007 ",
      hashtags: ["#productivity", "apps", "##apps", "time management", "#ai!", "", "a1", "b2", "c3", "d4", "e5"],
    }]);
    expect(copy).toEqual({
      caption: "Three apps that save me two hours a day",
      hashtags: ["#productivity", "#apps", "#timemanagement", "#ai", "#a1", "#b2", "#c3", "#d4"],
    });
  });

  it("keeps non-Latin hashtags (Hinglish creators)", () => {
    expect(resolvePostCopy([{ type: "post", caption: "सुबह की आदत", hashtags: ["#सुबह", "morning"] }])!.hashtags).toEqual(["#सुबह", "#morning"]);
  });

  it("none when the model wrote none", () => {
    expect(resolvePostCopy([{ type: "hook", title: "Hi there" }])).toBeNull();
  });
});

describe("bulk queue limits", () => {
  it("is the Agency (Studio) plan's, up to 10 videos", () => {
    expect(bulkAllowed("studio")).toBe(true);
    expect(bulkAllowed("pro")).toBe(false);
    expect(bulkAllowed("free")).toBe(false);
    expect(BULK_MAX_VIDEOS).toBe(10);
  });
});
