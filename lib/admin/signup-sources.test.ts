import { describe, expect, it } from "vitest";
import { sourceOf, summariseSignupSources, type RawSignupSource } from "./signup-sources";

const row = (over: Partial<RawSignupSource>): RawSignupSource => ({ utm: null, referrer: null, landing: null, ran: false, paid: false, ...over });

describe("sourceOf", () => {
  it("credits a UTM source before the referrer", () => {
    expect(sourceOf({ utm: "meta/paid/bf26", referrer: "instagram.com" })).toBe("utm: meta");
  });
  it("folds search engines and app hosts into one channel", () => {
    expect(sourceOf({ utm: null, referrer: "google.com" })).toBe("google");
    expect(sourceOf({ utm: null, referrer: "www.google.co.in" })).toBe("google");
    expect(sourceOf({ utm: null, referrer: "l.instagram.com" })).toBe("instagram.com");
    expect(sourceOf({ utm: null, referrer: "t.co" })).toBe("x.com");
  });
  it("treats our own host as direct, and a missing value as not recorded", () => {
    expect(sourceOf({ utm: null, referrer: "clipiro.com" })).toBe("direct");
    expect(sourceOf({ utm: null, referrer: "direct" })).toBe("direct");
    expect(sourceOf({ utm: null, referrer: null })).toBe("not recorded");
  });
});

describe("summariseSignupSources", () => {
  it("counts signups, AutoClip runs and payers per source, biggest first", () => {
    const { bySource } = summariseSignupSources([
      row({ referrer: "google.com", ran: true }),
      row({ referrer: "google.com", ran: true, paid: true }),
      row({ referrer: "google.com" }),
      row({ referrer: "direct" }),
    ]);
    expect(bySource).toEqual([
      { source: "google", signups: 3, ranAutoClip: 2, paid: 1 },
      { source: "direct", signups: 1, ranAutoClip: 0, paid: 0 },
    ]);
  });
  it("folds the long tail into 'other' so the list stays short", () => {
    const rows = ["a.com", "b.com", "c.com", "d.com"].map((referrer) => row({ referrer }));
    const { bySource } = summariseSignupSources(rows, 3);
    expect(bySource.map((r) => r.source)).toEqual(["a.com", "b.com", "other"]);
    expect(bySource[2].signups).toBe(2);
  });
  it("groups landing pages and does not show a video file as one", () => {
    const { byLanding } = summariseSignupSources([
      row({ landing: "/gta-6-clip-maker" }),
      row({ landing: "/gta-6-clip-maker" }),
      row({ landing: "/hero/demo/cr2-long.mp4" }),
    ]);
    expect(byLanding.map((r) => [r.source, r.signups])).toEqual([["/gta-6-clip-maker", 2], ["/ (asset)", 1]]);
  });
});
