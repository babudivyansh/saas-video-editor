import { describe, expect, it, vi } from "vitest";

// AUTH-011: App Links verification file.

const env: { ANDROID_APP_CERT_SHA256?: string } = {};
vi.mock("@/lib/env", () => ({ env }));
const { GET } = await import("./route");
const fp = Array.from({ length: 32 }, (_, i) => (i + 16).toString(16).toUpperCase().padStart(2, "0")).join(":");

describe("GET /.well-known/assetlinks.json", () => {
  it("lists nothing until the app's fingerprints are set, so links keep opening the website", async () => {
    env.ANDROID_APP_CERT_SHA256 = undefined;
    expect(await GET().json()).toEqual([]);
  });

  it("lists the app and its signing fingerprints, skipping malformed ones", async () => {
    env.ANDROID_APP_CERT_SHA256 = ` ${fp.toLowerCase()} , not-a-fingerprint`;
    expect(await GET().json()).toEqual([
      { relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.clipiro.app", sha256_cert_fingerprints: [fp] } },
    ]);
  });
});
