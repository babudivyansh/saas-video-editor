import { NextResponse } from "next/server";
import { env } from "@/lib/env";

// GET /.well-known/assetlinks.json (AUTH-011): Android App Links. It tells
// Android that https://clipiro.com links (password reset) may open the
// Clipiro app (com.clipiro.app) directly. The fingerprints are the app's
// signing certificates (ANDROID_APP_CERT_SHA256); with none set this answers an
// empty list, so links keep opening the website.

export const dynamic = "force-dynamic";

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function GET() {
  const prints = (env.ANDROID_APP_CERT_SHA256 ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => FINGERPRINT.test(s));
  const body = prints.length
    ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "com.clipiro.app", sha256_cert_fingerprints: prints } }]
    : [];
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
