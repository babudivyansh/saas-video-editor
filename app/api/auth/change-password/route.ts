import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getAuthUser, invalidateAllSessions, revokeAllApiKeys } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendPasswordChangedAlertEmail } from "@/lib/email";
import { logger } from "@/lib/logger";
import { withRateLimit } from "@/lib/with-rate-limit";
import { validatePassword } from "@/lib/auth-validation";
import { greetingName } from "@/lib/display-name";

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { currentPassword, newPassword } = await req.json().catch(() => ({}));
  if (!currentPassword || typeof currentPassword !== "string" || !newPassword) {
    return NextResponse.json({ error: "currentPassword and newPassword required" }, { status: 400 });
  }
  const passwordError = validatePassword(newPassword);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: auth.userId } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (user.hasPassword === false) {
    return NextResponse.json(
      { error: "Your account doesn't have a password yet — use \"Forgot password\" on the sign-in page to set one." },
      { status: 400 },
    );
  }

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const passwordChangedAt = new Date();
  await prisma.user.update({ where: { id: auth.userId }, data: { passwordHash, passwordChangedAt, hasPassword: true } });

  // Kill every OTHER active session — the device that just typed the new
  // password correctly stays signed in (matches Stripe/GitHub/Vercel; forcing
  // this tab to also re-login immediately after a successful change is bad UX).
  // A failure here must not pass silently: the whole point of changing a
  // password after a compromise is that the intruder's session dies.
  let otherSessionsRevoked = true;
  await invalidateAllSessions(auth.userId, auth.sessionId).catch((e) => {
    otherSessionsRevoked = false;
    logger.error("change-password", "failed to sign out other sessions", e);
  });
  // API keys have no "this device" to keep — all of them go.
  await revokeAllApiKeys(auth.userId);

  // Non-preference-gated security alert — never suppressed by notification prefs.
  const timeStr = passwordChangedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  sendPasswordChangedAlertEmail(user.email, greetingName(user.name), timeStr)
    .catch((e) => logger.error("change-password", "alert email error", e));

  if (!otherSessionsRevoked) {
    return NextResponse.json(
      { error: "Your password was changed, but we couldn't sign out your other devices. Use \"Sign out all other devices\" under Security, or try again in a minute." },
      { status: 503 },
    );
  }
  return NextResponse.json({ success: true });
}

export const POST = withRateLimit(handlePOST, { limit: 10, windowSec: 900, keyBy: "user", name: "auth:change-password" });
