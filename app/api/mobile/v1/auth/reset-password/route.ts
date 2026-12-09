import type { NextRequest } from "next/server";
import { resetPasswordRequest } from "@clipiro/shared";
import { POST as web } from "@/app/api/auth/reset-password/route";
import { asMobileSession, callWeb, parseBody } from "@/lib/mobile/http";

// POST /api/mobile/v1/auth/reset-password { token, password } → { ok } (AUTH-011).
// The emailed reset link opens the app (Android App Links) and the app sets the
// new password here. Wraps /api/auth/reset-password: its single-use token, rate
// limits, password rules, and signing out every device.
export async function POST(req: NextRequest) {
  const body = await parseBody(req, resetPasswordRequest);
  if (!body.ok) return body.res;
  return asMobileSession(await callWeb(web, req, body.data));
}
