// Which sessions get a Sentry replay (app/components/analytics/NewUserReplay.tsx).
// Dependency-free so it can be unit-tested.

/** Accounts younger than this are recorded. */
export const NEW_USER_REPLAY_DAYS = 3;

export const ANALYTICS_CONSENT_COOKIE = "cookie_consent_analytics";

export function analyticsDenied(cookies: string): boolean {
  return cookies.split(/;\s*/).includes(`${ANALYTICS_CONSENT_COOKIE}=denied`);
}

export function shouldRecordReplay(p: { createdAt: string; cookies: string; now: number }): boolean {
  if (analyticsDenied(p.cookies)) return false;
  const created = Date.parse(p.createdAt);
  if (Number.isNaN(created)) return false;
  return p.now - created < NEW_USER_REPLAY_DAYS * 86_400_000;
}
