import { describe, expect, it } from "vitest";
import { planEndEmailKind } from "./plan-end-email";

const now = new Date("2026-12-19T06:00:00Z");
const day = 86_400_000;
const sub = (over: Partial<Parameters<typeof planEndEmailKind>[0]> = {}) => ({
  razorpaySubscriptionId: "sub_1" as string | null,
  subscriptionCancelledAt: null as Date | null,
  trialEndsAt: null as Date | null,
  ...over,
});

describe("planEndEmailKind", () => {
  it("sends nothing to an auto-renewing subscription", () => {
    expect(planEndEmailKind(sub(), false, now)).toBeNull();
  });

  it("tells an auto-renewing yearly plan over the RBI limit to approve the renewal", () => {
    expect(planEndEmailKind(sub(), true, now)).toBe("renewing");
  });

  it("warns a cancelled subscription that it is ending", () => {
    expect(planEndEmailKind(sub({ subscriptionCancelledAt: new Date(now.getTime() - day) }), false, now)).toBe("expiring");
  });

  it("warns a prepaid term with no mandate", () => {
    expect(planEndEmailKind(sub({ razorpaySubscriptionId: null }), false, now)).toBe("expiring");
  });

  it("leaves a running trial to the trial-ending email", () => {
    expect(planEndEmailKind(sub({ trialEndsAt: new Date(now.getTime() + 2 * day) }), false, now)).toBeNull();
    expect(planEndEmailKind(sub({ trialEndsAt: new Date(now.getTime() + 2 * day), subscriptionCancelledAt: now }), false, now)).toBeNull();
  });

  it("treats a trial that has already ended like any other plan", () => {
    expect(planEndEmailKind(sub({ trialEndsAt: new Date(now.getTime() - day), subscriptionCancelledAt: now }), false, now)).toBe("expiring");
  });
});
