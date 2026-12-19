import { afterEach, describe, expect, it, vi } from "vitest";
import {
  encodePendingEvent,
  marketingDeniedIn,
  metaPixelExcludedPath,
  metaPixelId,
  minorToMajor,
  parsePendingEvent,
} from "./meta-pixel";

afterEach(() => vi.unstubAllEnvs());

describe("metaPixelId", () => {
  it("is off when unset or not a numeric dataset id", () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "");
    expect(metaPixelId()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "abc<script>");
    expect(metaPixelId()).toBeNull();
  });
  it("accepts a trimmed numeric id", () => {
    vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", " 1671907320536413 ");
    expect(metaPixelId()).toBe("1671907320536413");
  });
});

describe("marketingDeniedIn", () => {
  it("treats a missing cookie as allowed, like the rest of the site", () => {
    expect(marketingDeniedIn("")).toBe(false);
    expect(marketingDeniedIn("session=x; locale=en")).toBe(false);
    expect(marketingDeniedIn("cookie_consent_marketing=granted")).toBe(false);
  });
  it("honours an explicit opt-out anywhere in the string", () => {
    expect(marketingDeniedIn("a=1; cookie_consent_marketing=denied; b=2")).toBe(true);
  });
});

describe("pending event cookie", () => {
  it("round-trips a signup event id", () => {
    const raw = encodePendingEvent("CompleteRegistration", "a1b2c3d4e5f6a7b8");
    expect(parsePendingEvent(raw)).toEqual({ name: "CompleteRegistration", eventId: "a1b2c3d4e5f6a7b8" });
  });
  it("refuses events a cookie must not be able to trigger, and junk ids", () => {
    expect(parsePendingEvent("Purchase.a1b2c3d4e5f6a7b8")).toBeNull();
    expect(parsePendingEvent("CompleteRegistration.x")).toBeNull();
    expect(parsePendingEvent("CompleteRegistration.<img src=x>")).toBeNull();
    expect(parsePendingEvent("nodot")).toBeNull();
    expect(parsePendingEvent(null)).toBeNull();
  });
});

it("keeps the Pixel off the admin console and API routes", () => {
  expect(metaPixelExcludedPath("/admin")).toBe(true);
  expect(metaPixelExcludedPath("/admin/users")).toBe(true);
  expect(metaPixelExcludedPath("/administrator-guide")).toBe(false);
  expect(metaPixelExcludedPath("/pricing")).toBe(false);
});

it("converts Razorpay minor units to Meta's major-unit value", () => {
  expect(minorToMajor(49900)).toBe(499);
  expect(minorToMajor(1999)).toBe(19.99);
});
