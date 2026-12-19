import { describe, expect, it } from "vitest";
import {
  attributionFromParams,
  buildAttributionCookie,
  buildFirstTouchCookie,
  isAssetPath,
  parseAttributionCookie,
  parseFirstTouchCookie,
} from "./marketing-attribution";

describe("first-touch cookie", () => {
  it("records the referring host (without www) and the landing path", () => {
    const v = buildFirstTouchCookie("https://www.Google.com/search?q=gta+clips", "clipiro.com", "/gta-6-clip-maker");
    expect(v).toBe("google.com|/gta-6-clip-maker");
    expect(parseFirstTouchCookie(v)).toEqual({ referrer: "google.com", landing: "/gta-6-clip-maker" });
  });

  it("calls no referer, our own host, or a malformed referer 'direct'", () => {
    expect(buildFirstTouchCookie(null, "clipiro.com", "/")).toBe("direct|/");
    expect(buildFirstTouchCookie("https://www.clipiro.com/pricing", "clipiro.com", "/login")).toBe("direct|/login");
    expect(buildFirstTouchCookie("not a url", "clipiro.com", "/")).toBe("direct|/");
  });

  // Behind Hostinger's proxy the request host isn't clipiro.com, so the public
  // host is passed too; clipiro.com must never be recorded as a referrer.
  it("treats any of our hosts as 'direct', including the public one behind a proxy", () => {
    expect(buildFirstTouchCookie("https://clipiro.com/blog", ["localhost", "clipiro.com"], "/gta-6-clip-maker")).toBe("direct|/gta-6-clip-maker");
    expect(buildFirstTouchCookie("https://www.google.com/", ["localhost", "clipiro.com"], "/")).toBe("google.com|/");
  });

  it("knows a file request is not a landing page", () => {
    expect(isAssetPath("/hero/demo/cr2-long.mp4")).toBe(true);
    expect(isAssetPath("/robots.txt")).toBe(true);
    expect(isAssetPath("/gta-6-clip-maker")).toBe(false);
    expect(isAssetPath("/tools/auto-clip")).toBe(false);
    expect(isAssetPath("/legal/terms.html")).toBe(false);
  });

  it("never stores a query string or odd characters in the path", () => {
    expect(buildFirstTouchCookie(null, "clipiro.com", "/a<b>")).toBe("direct|/");
    expect(buildFirstTouchCookie(null, "clipiro.com", `/${"x".repeat(100)}`)).toBe("direct|/");
  });

  it("parses tolerantly", () => {
    expect(parseFirstTouchCookie(undefined)).toBeNull();
    expect(parseFirstTouchCookie("bad host!|/x")).toBeNull();
    expect(parseFirstTouchCookie("t.co|")).toEqual({ referrer: "t.co", landing: "/" });
  });
});

describe("buildAttributionCookie", () => {
  it("joins the three values", () => {
    expect(buildAttributionCookie("newsletter", "email", "launch")).toBe("newsletter|email|launch");
  });

  it("returns null when nothing survives normalization, so no cookie is set", () => {
    expect(buildAttributionCookie(null, null, null)).toBeNull();
    expect(buildAttributionCookie("", "", "")).toBeNull();
    expect(buildAttributionCookie("<script>", "  ", "!!")).toBeNull();
  });

  it("keeps a partial tuple", () => {
    expect(buildAttributionCookie("twitter", null, null)).toBe("twitter||");
  });

  it("lowercases", () => {
    expect(buildAttributionCookie("Twitter", "CPC", null)).toBe("twitter|cpc|");
  });

  // These values are attacker-controlled and end up in a unique index, so
  // anything that isn't a short, boring token has to be dropped.
  it("drops values that are too long rather than truncating into a new distinct value", () => {
    expect(buildAttributionCookie("a".repeat(33), null, null)).toBeNull();
  });

  it("drops values containing the field separator", () => {
    expect(buildAttributionCookie("a|b", null, null)).toBeNull();
  });

  it("drops values with punctuation, spaces, or markup", () => {
    for (const bad of ["a b", "a.b", "a/b", "<img>", "a'b", "a;b"]) {
      expect(buildAttributionCookie(bad, null, null)).toBeNull();
    }
  });
});

describe("parseAttributionCookie", () => {
  it("round-trips a value built by buildAttributionCookie", () => {
    const raw = buildAttributionCookie("newsletter", "email", "launch")!;
    expect(parseAttributionCookie(raw)).toEqual({ source: "newsletter", medium: "email", campaign: "launch" });
  });

  it("returns null for absent or empty input", () => {
    expect(parseAttributionCookie(null)).toBeNull();
    expect(parseAttributionCookie(undefined)).toBeNull();
    expect(parseAttributionCookie("")).toBeNull();
    expect(parseAttributionCookie("||")).toBeNull();
  });

  // A cookie is user-editable. Attribution is best-effort metadata and must
  // never be able to fail a registration.
  it("tolerates malformed input without throwing", () => {
    expect(() => parseAttributionCookie("garbage")).not.toThrow();
    expect(() => parseAttributionCookie("a|b|c|d|e")).not.toThrow();
    expect(() => parseAttributionCookie("|".repeat(500))).not.toThrow();
  });

  it("strips injected junk from a hand-edited cookie", () => {
    expect(parseAttributionCookie("<script>|email|launch")).toEqual({
      source: "",
      medium: "email",
      campaign: "launch",
    });
  });

  it("returns null when every field is junk", () => {
    expect(parseAttributionCookie("<a>|<b>|<c>")).toBeNull();
  });
});

describe("attributionFromParams", () => {
  const q = (s: string) => new URLSearchParams(s);
  it("prefers UTM tags", () => {
    expect(attributionFromParams(q("utm_source=meta&utm_medium=paid&utm_campaign=bf26&fbclid=x"))).toBe("meta|paid|bf26");
  });
  it("falls back to the ad platform click id", () => {
    expect(attributionFromParams(q("fbclid=IwAR123"))).toBe("facebook|click|");
    expect(attributionFromParams(q("gclid=abc"))).toBe("google|cpc|");
  });
  it("records nothing for a plain visit", () => {
    expect(attributionFromParams(q("ref=abc"))).toBeNull();
  });
});
