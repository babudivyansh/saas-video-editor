import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { validateDoc } from "@/lib/editor/types";
import {
  assembleMontageDoc, defaultMontageLabel, estimateMontageSec, findMontageFormat, MONTAGE_FORMATS, MONTAGE_MAX_SEC,
  montageFormatOf, montageTemplateId, parseMontageRequest, type MontageItem,
} from "./montage";
import { findSfx } from "./sfx";
import { AUTO_EDIT_MUSIC } from "./music";

let n = 0;
const newId = () => `m-${++n}`;
const items = (k: number, dur = 6): MontageItem[] => Array.from({ length: k }, (_, i) => ({ assetId: `clip${i}`, durationSec: dur }));
const fmt = (id: string) => findMontageFormat(id)!;

describe("montage formats", () => {
  it("are five valid recipes with music and effects that exist", () => {
    expect(MONTAGE_FORMATS.map((f) => f.id)).toEqual(["year-recap", "then-now", "transformation", "look-transition", "timestamps"]);
    for (const f of MONTAGE_FORMATS) {
      expect(f.minItems, f.id).toBeGreaterThanOrEqual(2);
      expect(f.maxItems, f.id).toBeLessThanOrEqual(20);
      expect(AUTO_EDIT_MUSIC.some((m) => m.mood === f.music), f.id).toBe(true);
      for (const id of [f.sfxIds.whoosh, f.sfxIds.hit]) if (id) expect(findSfx(id), `${f.id} ${id}`).not.toBeNull();
    }
    expect(montageFormatOf(montageTemplateId("then-now"))?.id).toBe("then-now");
    expect(montageFormatOf("velocity")).toBeNull();
  });

  it("labels clips by month, then/now, before/after or time of day", () => {
    expect([0, 3, 11].map((i) => defaultMontageLabel(fmt("year-recap"), i, 12))).toEqual(["Jan", "Apr", "Dec"]);
    expect([0, 1, 2, 3].map((i) => defaultMontageLabel(fmt("then-now"), i, 4))).toEqual(["THEN", "THEN", "NOW", "NOW"]);
    expect(defaultMontageLabel(fmt("transformation"), 2, 3)).toBe("AFTER");
    expect(defaultMontageLabel(fmt("timestamps"), 0, 8)).toBe("7:00 AM");
    expect(defaultMontageLabel(fmt("look-transition"), 2, 5)).toBeNull();
  });
});

describe("assembleMontageDoc", () => {
  it("every format makes a valid, muted, beat-cut doc under the length cap", () => {
    for (const f of MONTAGE_FORMATS) {
      const r = assembleMontageDoc({ format: f, items: items(Math.min(f.maxItems, 8)), newId, music: { assetId: "bed", durationSec: 60 }, musicBeats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4] });
      expect(validateDoc(r.doc), f.id).toBeNull();
      expect(r.durationSec, f.id).toBeLessThanOrEqual(MONTAGE_MAX_SEC);
      expect(r.doc.tracks.video.every((c) => c.muted && c.volume === 0), f.id).toBe(true);
      // The opener holds under the hook line.
      expect(r.doc.tracks.video[0]!.duration, f.id).toBeGreaterThanOrEqual(f.openerSec - 0.3);
      expect(r.doc.tracks.text.some((t) => !t.name && t.timelineStart === 0), f.id).toBe(true);
      expect(r.moments[0], f.id).toEqual({ at: 0, label: "Text hook" });
    }
  });

  it("year recap: month labels on every clip after the opener, a flash on each cut", () => {
    const r = assembleMontageDoc({ format: fmt("year-recap"), items: items(13), newId });
    const labels = r.doc.tracks.text.filter((t) => t.name === "Montage label").map((t) => t.text);
    expect(labels).toEqual(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    // Fewer clips still start in January.
    const few = assembleMontageDoc({ format: fmt("year-recap"), items: items(5), newId });
    expect(few.doc.tracks.text.filter((t) => t.name === "Montage label").map((t) => t.text)).toEqual(["Jan", "Apr", "Jul", "Oct"]);
    expect(r.doc.tracks.video.slice(0, -1).every((c) => c.transitionOut === "dipToWhite")).toBe(true);
  });

  it("then vs now flashes at the switch and zooms elsewhere; the user's own labels win", () => {
    const its = items(4).map((x, i) => ({ ...x, label: i === 3 ? "Today" : null }));
    const r = assembleMontageDoc({ format: fmt("then-now"), items: its, newId });
    const tx = r.doc.tracks.video.map((c) => c.transitionOut ?? null);
    expect(tx).toEqual(["zoomIn", "dipToWhite", "zoomIn", null]);
    expect(r.doc.tracks.text.filter((t) => t.name === "Montage label").map((t) => t.text)).toEqual(["THEN", "NOW", "Today"]);
    expect(r.moments.some((m) => m.label === "Flash to NOW")).toBe(true);
  });

  it("snaps cuts onto the music's beats", () => {
    const beats = Array.from({ length: 40 }, (_, i) => 0.47 * (i + 1));
    const r = assembleMontageDoc({ format: fmt("look-transition"), items: items(6), newId, music: { assetId: "bed", durationSec: 30 }, musicBeats: beats });
    for (const c of r.doc.tracks.video.slice(1)) {
      expect(beats.some((b) => Math.abs(b - c.timelineStart) < 0.002), String(c.timelineStart)).toBe(true);
    }
  });

  it("a short clip shortens its slot; past the cap clips are left out", () => {
    const r = assembleMontageDoc({ format: fmt("timestamps"), items: [{ assetId: "a", durationSec: 6 }, { assetId: "b", durationSec: 0.9 }, { assetId: "c", durationSec: 6 }], newId });
    expect(r.doc.tracks.video[1]!.duration).toBeCloseTo(0.9, 2);
    const long = assembleMontageDoc({ format: fmt("timestamps"), items: items(15, 30).map((x) => ({ ...x })), newId });
    expect(long.durationSec).toBeLessThanOrEqual(MONTAGE_MAX_SEC);
  });

  it("the estimate matches the plan and stays under the cap", () => {
    expect(estimateMontageSec(fmt("year-recap"), 13)).toBe(15);
    expect(estimateMontageSec(fmt("timestamps"), 50)).toBe(MONTAGE_MAX_SEC);
  });
});

describe("parseMontageRequest", () => {
  it("checks the format and the clip count, de-duplicates, trims labels and the title", () => {
    expect(parseMontageRequest({ format: "nope", assetIds: ["aaaaaa1", "aaaaaa2"] })).toBe("Pick a montage format");
    expect(parseMontageRequest({ format: "year-recap", assetIds: ["aaaaaa1", "aaaaaa1", "aaaaaa2"] })).toMatch(/at least 4/);
    const ok = parseMontageRequest({ format: "then-now", assetIds: ["aaaaaa1", "aaaaaa2", "aaaaaa2"], labels: ["  ", "x".repeat(40)], title: "  The sun  " });
    expect(ok).toMatchObject({ assetIds: ["aaaaaa1", "aaaaaa2"], labels: [null, "x".repeat(24)], title: "The sun" });
    expect(parseMontageRequest({ format: "transformation", assetIds: Array.from({ length: 7 }, (_, i) => `asset-${i}`) })).toMatch(/up to 6/);
  });
});
