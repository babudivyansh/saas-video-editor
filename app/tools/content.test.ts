import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_TOOLS as LISTED, VIDEO_STUDIO_TOOL } from "@/app/components/featureLinks";
import { TOOL_CONTENT } from "./content";
import { TOOL_IMAGES } from "./toolImages";

// Video Studio's copy is checked before its page goes public, not after.
const ALL_TOOLS = LISTED.includes(VIDEO_STUDIO_TOOL) ? LISTED : [...LISTED, VIDEO_STUDIO_TOOL];

describe("tool marketing content", () => {
  it("has an entry for every tool", () => {
    const missing = ALL_TOOLS.filter((tool) => !TOOL_CONTENT[tool.slug]).map((tool) => tool.slug);
    expect(missing).toEqual([]);
  });

  it("has no orphaned entries", () => {
    const slugs = new Set(ALL_TOOLS.map((tool) => tool.slug));
    const orphans = Object.keys(TOOL_CONTENT).filter((slug) => !slugs.has(slug));
    expect(orphans).toEqual([]);
  });

  it("never tells people the free tools cost credits", () => {
    // The downloaders went free on 2026-10-30 but their pages still said
    // "One credit per import, refunded if it fails" (fixed 2026-11-06).
    for (const slug of ["youtube-downloader", "instagram-downloader"]) {
      const text = JSON.stringify(TOOL_CONTENT[slug]);
      expect(text, slug).not.toMatch(/\b(one|1) credit\b/i);
      expect(text, slug).not.toMatch(/refunded (automatically )?if it fails/i);
      expect(text, slug).toMatch(/free/i);
    }
  });

  it("uses unique slugs across all three categories", () => {
    const slugs = ALL_TOOLS.map((tool) => tool.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("gives every tool three steps and at least three benefits and FAQs", () => {
    for (const tool of ALL_TOOLS) {
      const content = TOOL_CONTENT[tool.slug];
      expect(content.steps, `${tool.slug} steps`).toHaveLength(3);
      expect(content.benefits.length, `${tool.slug} benefits`).toBeGreaterThanOrEqual(3);
      expect(content.faqs.length, `${tool.slug} faqs`).toBeGreaterThanOrEqual(3);
    }
  });

  it("opens every tool page with a self-contained definition", () => {
    for (const tool of ALL_TOOLS) {
      const { definition } = TOOL_CONTENT[tool.slug];
      expect(definition, tool.slug).toMatch(/^Clipiro(’s|'s)? .+ is (a|an) /);
      expect(definition.length, `${tool.slug} definition`).toBeLessThanOrEqual(200);
      expect(definition.endsWith("."), tool.slug).toBe(true);
    }
  });

  it("keeps meta descriptions within the length Google renders", () => {
    for (const tool of ALL_TOOLS) {
      const { metaDescription, metaTitle } = TOOL_CONTENT[tool.slug];
      expect(metaDescription.length, `${tool.slug} description`).toBeLessThanOrEqual(165);
      expect(metaTitle.length, `${tool.slug} title`).toBeLessThanOrEqual(60);
    }
  });

  // Plan minute grants live in prisma/seed.ts (DB rows, not importable without
  // a database client), so read them as text: the AutoClip pricing FAQ quoted
  // Creator's old 150 minutes for a month after the 2026-10-30 restructure.
  it("quotes each plan's monthly Clip Minutes as seeded", () => {
    const seed = readFileSync(path.join(process.cwd(), "prisma/seed.ts"), "utf8");
    const answer = TOOL_CONTENT["auto-clip"].faqs.find((f) => f.question === "How is AutoClip priced?")!.answer;
    const rows = [...seed.matchAll(/name: "(\w+) \(Monthly\)".*?monthlyMinutes: (\d+)/g)];
    expect(rows.length).toBeGreaterThan(0);
    for (const [, plan, minutes] of rows) {
      expect(answer, plan).toMatch(new RegExp(`${plan}( includes)? ${Number(minutes).toLocaleString("en-US")}\\b`));
    }
  });
});

describe("tool artwork", () => {
  it("only declares artwork for real tools", () => {
    const known = new Set(ALL_TOOLS.map((t) => t.slug));
    expect(Object.keys(TOOL_IMAGES).filter((slug) => !known.has(slug))).toEqual([]);
  });

  it("has every declared file on disk", () => {
    // public/tools once held 44 committed assets that no code referenced. This
    // catches the inverse — a registry entry pointing at a file that is gone.
    const missing: string[] = [];
    for (const set of Object.values(TOOL_IMAGES)) {
      for (const image of [set.primary, set.secondary]) {
        if (!image) continue;
        if (!existsSync(path.join(process.cwd(), "public", image.src))) missing.push(image.src);
      }
    }
    expect(missing).toEqual([]);
  });

  it("describes each piece of artwork distinctly", () => {
    for (const [slug, set] of Object.entries(TOOL_IMAGES)) {
      expect(set.primary.alt.length, `${slug} primary alt`).toBeGreaterThan(30);
      expect(set.primary.width, `${slug} primary width`).toBeGreaterThan(0);
      expect(set.primary.blurDataURL, `${slug} primary blur`).toMatch(/^data:image\/webp;base64,/);
      if (set.secondary) {
        expect(set.secondary.alt, `${slug} secondary alt`).not.toBe(set.primary.alt);
        expect(set.secondary.blurDataURL, `${slug} secondary blur`).toMatch(/^data:image\/webp;base64,/);
      }
    }
  });
});

describe("Autopilot page numbers", () => {
  it("quotes the limits and prices lib/auto-edit/billing.ts enforces", async () => {
    const b = await import("@/lib/auto-edit/billing");
    const text = JSON.stringify(TOOL_CONTENT.autopilot);
    expect(text).toContain(`up to ${b.AUTO_EDIT_MAX_SEC / 60} minutes`);
    expect(text).toContain(`${b.AUTO_EDIT_FREE_MAX_SEC / 60} minute on the free plan`);
    expect(text).toContain(`plus ${b.AUTO_EDIT_CREDITS} AI credits`);
    expect(text).toContain(`costs ${b.AUTO_EDIT_TWEAK_CREDITS} credits`);
    expect(text).toContain(`includes ${b.AUTO_EDIT_FREE_PER_MONTH} Autopilot edits a month`);
  });
});
