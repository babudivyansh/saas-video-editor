import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOrganizationNode } from "./organization";

afterEach(() => vi.unstubAllEnvs());

describe("buildOrganizationNode telephone", () => {
  it("is on the organization and its contact point, without spacing", () => {
    vi.stubEnv("BUSINESS_TELEPHONE", "+91 12345-67890");
    expect(buildOrganizationNode()).toMatchObject({ telephone: "+911234567890", contactPoint: { telephone: "+911234567890" } });
  });
  it.each(["", "1234567890", "call us"])("is absent for %j", (value) => {
    vi.stubEnv("BUSINESS_TELEPHONE", value);
    expect(buildOrganizationNode()).not.toHaveProperty("telephone");
  });
});
