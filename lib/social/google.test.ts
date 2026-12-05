import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" } }));
vi.mock("./oauth", () => ({ redirectUri: () => "https://clipiro.test/api/social/callback/youtube" }));

import { SCOPES, getAuthUrl } from "./google";

// The YouTube connect must ask only for the three YouTube scopes. drive.readonly
// is a RESTRICTED Google scope (yearly security assessment) and was dropped on
// 2026-12-06 so OAuth verification can go through the normal review.
describe("YouTube OAuth scopes", () => {
  it("requests exactly the three YouTube scopes", () => {
    expect(SCOPES).toEqual([
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
      "https://www.googleapis.com/auth/youtube.upload",
    ]);
  });

  it("never asks for Google Drive, nor carries old grants over", () => {
    const url = new URL(getAuthUrl("state-1", "challenge-1"));
    const scope = url.searchParams.get("scope") ?? "";
    expect(scope).not.toMatch(/drive/);
    expect(scope.split(" ")).toHaveLength(3);
    expect(url.searchParams.has("include_granted_scopes")).toBe(false);
    expect(url.searchParams.get("access_type")).toBe("offline");
  });
});
