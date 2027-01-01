import { describe, expect, it } from "vitest";
import { fitRunToSource, makesOneClip, sourceDurationError, sourceFileError, sourceLimitsHint, sourceRefusal } from "./autoclip-source";
import { MAX_UPLOAD_BYTES_BY_TIER, TIER_MAX_AUTOCLIP_SOURCE_SECONDS, type TierId } from "@/lib/plans/tiers";

const TIERS: TierId[] = ["free", "creator", "pro", "studio"];
const mp4 = (size: number) => ({ type: "video/mp4", name: "stream.mp4", size });

describe("sourceFileError", () => {
  it("allows a file right at each plan's size limit and refuses one byte over", () => {
    for (const tier of TIERS) {
      const max = MAX_UPLOAD_BYTES_BY_TIER[tier];
      expect(sourceFileError(mp4(max), tier), tier).toBeNull();
      expect(sourceFileError(mp4(max + 1), tier), tier).toMatch(/plan's limit/);
    }
  });

  // The old flat 500 MB cap blocked paid plans from what they pay for.
  it("lets a Studio user pick a 3 GB stream recording", () => {
    expect(sourceFileError(mp4(3 * 1024 ** 3), "studio")).toBeNull();
  });

  it("names the plan and its limit", () => {
    expect(sourceFileError(mp4(1.2 * 1024 ** 3), "free")).toBe(
      "That video is over 1 GB, the Starter plan's limit. Trim or compress it, or upgrade for larger files.",
    );
    expect(sourceFileError(mp4(2 * 1024 ** 3), "creator")).toMatch(/over 1.5 GB, the Creator plan's limit/);
  });

  it("defers to the server while the plan is unknown", () => {
    expect(sourceFileError(mp4(3 * 1024 ** 3), undefined)).toBeNull();
  });

  it("still refuses a file that isn't a video", () => {
    expect(sourceFileError({ type: "application/pdf", name: "notes.pdf", size: 10 }, "studio")).toMatch(/MP4, MOV or WebM/);
    expect(sourceFileError({ type: "", name: "clip.MOV", size: 10 }, "free")).toBeNull();
  });
});

describe("sourceDurationError", () => {
  it("allows each plan's full length and refuses a second over", () => {
    for (const tier of TIERS) {
      const max = TIER_MAX_AUTOCLIP_SOURCE_SECONDS[tier];
      expect(sourceDurationError(max, tier), tier).toBeNull();
      expect(sourceDurationError(max + 1, tier), tier).toMatch(/plan's limit/);
    }
  });

  // The old flat 90-minute cap: a 3-hour stream on Pro (4 h) was refused.
  it("lets a Pro user pick a 3-hour stream", () => {
    expect(sourceDurationError(3 * 3600, "pro")).toBeNull();
  });

  it("formats the limit as the plan page does", () => {
    expect(sourceDurationError(31 * 60, "free")).toMatch(/over 30 min, the Starter plan's limit/);
    expect(sourceDurationError(5 * 3600, "pro")).toMatch(/over 4 h, the Pro plan's limit/);
  });

  it("refuses under 15 seconds on every plan, and ignores an unknown length", () => {
    expect(sourceDurationError(14.9, "studio")).toMatch(/under 15 seconds.*Caption Studio/);
    // Real phone videos that were turned away until 2027-01-01.
    expect(sourceDurationError(42, "free")).toBeNull();
    expect(sourceDurationError(15, "free")).toBeNull();
    expect(sourceDurationError(null, "free")).toBeNull();
    expect(sourceDurationError(Number.NaN, "free")).toBeNull();
  });
});

describe("sourceLimitsHint", () => {
  it("shows the plan's own limits, not the old flat 500 MB / 1 h 30 m", () => {
    expect(sourceLimitsHint("free")).toBe("MP4, MOV or WebM · up to 1 GB · 15 sec to 30 min");
    expect(sourceLimitsHint("pro")).toBe("MP4, MOV or WebM · up to 2 GB · 15 sec to 4 h");
    expect(sourceLimitsHint("studio")).toBe("MP4, MOV or WebM · up to 5 GB · 15 sec to 6 h");
  });
});

describe("sourceRefusal", () => {
  it("names the reason a video was turned away", () => {
    expect(sourceRefusal({ type: "application/pdf", name: "notes.pdf", size: 10 }, null, "free")).toBe("type");
    expect(sourceRefusal(mp4(3 * 1024 ** 3), null, "free")).toBe("size");
    expect(sourceRefusal(null, 8, "free")).toBe("short");
    expect(sourceRefusal(null, 31 * 60, "free")).toBe("long");
  });

  it("is null for a video AutoClip takes, or one whose length is unknown", () => {
    expect(sourceRefusal(mp4(10), 90, "free")).toBeNull();
    expect(sourceRefusal(null, null, "free")).toBeNull();
  });
});

describe("fitRunToSource", () => {
  const run = (minDuration: number, maxDuration: number) => ({ minDuration, maxDuration, clipCount: 8, aspectRatio: "9:16" });

  it("makes one clip of nearly the whole video when it is under a minute", () => {
    expect(fitRunToSource(42, run(15, 60))).toEqual({ minDuration: 41, maxDuration: 42, clipCount: 1, aspectRatio: "9:16" });
  });
  it("still works when the chosen length is longer than the video", () => {
    expect(fitRunToSource(42, run(60, 120))).toMatchObject({ minDuration: 41, maxDuration: 42, clipCount: 1 });
  });
  it("keeps a shorter length the user chose", () => {
    expect(fitRunToSource(42, run(5, 30))).toMatchObject({ minDuration: 29, maxDuration: 30, clipCount: 1 });
  });
  it("leaves a video of a minute or more alone", () => {
    expect(fitRunToSource(60, run(15, 60))).toEqual(run(15, 60));
  });
});

describe("makesOneClip", () => {
  it("is true from 15 seconds up to a minute", () => {
    expect([14, 15, 42, 59.9, 60, null].map(makesOneClip)).toEqual([false, true, true, true, false, false]);
  });
});
