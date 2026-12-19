import { describe, expect, it } from "vitest";
import { analyticsDenied, shouldRecordReplay } from "./new-user-replay";

const now = Date.parse("2026-12-19T10:00:00Z");

describe("shouldRecordReplay", () => {
  it("records an account created in the last few days", () => {
    expect(shouldRecordReplay({ createdAt: "2026-12-18T10:00:00Z", cookies: "", now })).toBe(true);
  });

  it("leaves older accounts alone", () => {
    expect(shouldRecordReplay({ createdAt: "2026-12-01T10:00:00Z", cookies: "", now })).toBe(false);
  });

  it("never records when Analytics is switched off", () => {
    expect(shouldRecordReplay({ createdAt: "2026-12-19T09:00:00Z", cookies: "a=1; cookie_consent_analytics=denied", now })).toBe(false);
  });

  it("ignores a malformed date", () => {
    expect(shouldRecordReplay({ createdAt: "nope", cookies: "", now })).toBe(false);
  });
});

describe("analyticsDenied", () => {
  it("matches only the exact denied value", () => {
    expect(analyticsDenied("cookie_consent_analytics=granted")).toBe(false);
    expect(analyticsDenied("cookie_consent_analytics=denied")).toBe(true);
  });
});
