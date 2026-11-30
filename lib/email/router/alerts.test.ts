import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/notify", () => ({ notifyAdmins: vi.fn() }));

import { alertIsError, sentryAlertMessage } from "./alerts";

describe("email alerts in Sentry", () => {
  // CLIPIRO-WEB-1T and -27: one broken Mailjet key, two issues, because each
  // message carried a different request id.
  it("drops per-request ids so one alert is one Sentry issue", () => {
    const a = (id: string) => sentryAlertMessage({ kind: "provider_misconfigured", provider: "mailjet", message: `mailjet refused our API key (${id})` });
    expect(a("7a3097e9-aceb-4cdf-97b1-6c2f4845394a")).toBe("provider_misconfigured [mailjet]: mailjet refused our API key");
    expect(a("7a3097e9-aceb-4cdf-97b1-6c2f4845394a")).toBe(a("86d6bea4-9a91-42a7-bec5-f914b3587101"));
  });

  // CLIPIRO-WEB-26: Brevo at 270/300 of its free daily quota.
  it("pages only for alerts that need a person, not routine quota use", () => {
    expect(alertIsError({ kind: "quota_critical", severity: "critical" })).toBe(false);
    expect(alertIsError({ kind: "provider_misconfigured", severity: "critical" })).toBe(true);
    expect(alertIsError({ kind: "all_providers_unavailable", severity: "critical" })).toBe(true);
    expect(alertIsError({ kind: "fallback_active", severity: "warning" })).toBe(false);
  });
});
