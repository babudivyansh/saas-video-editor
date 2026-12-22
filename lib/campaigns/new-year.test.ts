import { afterEach, describe, expect, it, vi } from "vitest";
import { NEW_YEAR, newYearDiscountMinor, newYearOfferApplies, newYearOfferFor, newYearPhase } from "./new-year";

const OPEN = Date.parse("2026-12-27T00:00:00+05:30");
const LAST = Date.parse("2027-01-05T23:59:59+05:30");
const yearly = { intervalMonths: 12, currency: "INR" as const, trial: false };

afterEach(() => vi.unstubAllEnvs());

describe("New Year Sale window — IST edges", () => {
  it("opens at midnight IST on 27 Dec, the second the Christmas Sale ends", () => {
    expect(new Date(NEW_YEAR.startsAt).toISOString()).toBe("2026-12-26T18:30:00.000Z");
    expect(newYearPhase(OPEN - 1000)).toBe("before");
    expect(newYearPhase(OPEN)).toBe("live");
  });
  it("closes after 23:59:59 IST on 5 Jan", () => {
    expect(newYearPhase(LAST)).toBe("live");
    expect(newYearPhase(LAST + 1000)).toBe("over");
  });
});

describe("the yearly offer", () => {
  it("applies nothing until the Razorpay offer id is set", () => {
    vi.stubEnv("NEXT_PUBLIC_RAZORPAY_NY26_OFFER_ID", "");
    expect(newYearOfferApplies(yearly, OPEN)).toBe(false);
    expect(newYearOfferFor(yearly, OPEN)).toBeUndefined();
  });

  it("applies to a yearly INR, non-trial checkout inside the window only", () => {
    vi.stubEnv("NEXT_PUBLIC_RAZORPAY_NY26_OFFER_ID", "offer_ny26");
    expect(newYearOfferFor(yearly, OPEN)).toBe("offer_ny26");
    expect(newYearOfferFor(yearly, LAST + 1000)).toBeUndefined();
    expect(newYearOfferFor(yearly, OPEN - 1000)).toBeUndefined();
    expect(newYearOfferApplies({ ...yearly, intervalMonths: 1 }, OPEN)).toBe(false);
    expect(newYearOfferApplies({ ...yearly, currency: "USD" }, OPEN)).toBe(false);
    expect(newYearOfferApplies({ ...yearly, trial: true }, OPEN)).toBe(false);
  });

  it("takes 20% off: Pro yearly ₹19,791 → ₹15,833, i.e. ₹1,319/mo", () => {
    expect(newYearDiscountMinor(1_979_100)).toBe(395_820);
    expect((1_979_100 - newYearDiscountMinor(1_979_100)) / 100).toBeCloseTo(15_832.8, 1);
    expect(Math.floor((1_979_100 - newYearDiscountMinor(1_979_100)) / 100 / 12)).toBe(1319);
  });
});
