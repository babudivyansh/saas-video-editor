// Link hosts the Android app may import from (decision D3, 2026-12-07): every
// AutoClip source host except YouTube. The web keeps all of them. This is the
// server-side switch: the app reads it from /me (`linkHosts`) and the mobile
// jobs route enforces it, so YouTube can come back without an app release by
// returning SOURCE_HOSTS here.
import { APP_SOURCE_HOSTS, appLinkProblem } from "@clipiro/shared";

export function mobileLinkHosts(): string[] {
  return [...APP_SOURCE_HOSTS];
}

/** Why the app may not import this link, or null. */
export function mobileLinkProblem(url: string): string | null {
  return appLinkProblem(url, mobileLinkHosts());
}
