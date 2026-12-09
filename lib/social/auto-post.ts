import { env } from "@/lib/env";

// Which platforms Clipiro posts to by itself. Kept apart from
// lib/social/publish.ts (Prisma, Redis, S3) so account lists can say it
// cheaply.

/** Whether Clipiro posts to Instagram and Facebook itself (off until Meta App Review approves the publish scopes). */
export const metaPublishEnabled = () => env.META_PUBLISH_ENABLED === "true";

/** YouTube always; Instagram and Facebook once META_PUBLISH_ENABLED is on. */
export const autoPosts = (provider: string) =>
  provider === "youtube" || ((provider === "instagram" || provider === "facebook") && metaPublishEnabled());
