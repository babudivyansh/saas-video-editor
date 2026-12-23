import { z } from "zod";

// Validates env vars once, at server startup (see instrumentation.ts), so a
// misconfigured deploy fails fast with a clear message instead of crashing
// deep inside whichever request handler first hits a non-null assertion.
// Vars that gate an optional feature (AI providers, stock-content panels,
// etc.) stay optional here too — those already degrade gracefully at the
// call site ("not configured" UI, feature disabled) rather than needing the
// whole server to refuse to boot.

// NODE_ENV is deliberately not in this schema (and not on `env`) — Next.js
// sets it automatically, it's never user-configured, and treating it as an
// app secret would be framework-internal noise in a schema meant to catch
// deployment misconfiguration. Call sites keep reading it as `process.env.NODE_ENV`.
const schema = z.object({
  // Foundational — nothing works without these.
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),

  // Core product surface — uploads and billing are load-bearing everywhere.
  AWS_ACCESS_KEY_ID: z.string().min(1, "AWS_ACCESS_KEY_ID is required (uploads/rendering store to S3)"),
  AWS_SECRET_ACCESS_KEY: z.string().min(1, "AWS_SECRET_ACCESS_KEY is required (uploads/rendering store to S3)"),
  AWS_S3_BUCKET: z.string().min(1, "AWS_S3_BUCKET is required (uploads/rendering store to S3)"),
  AWS_REGION: z.string().default("us-east-1"),
  RAZORPAY_KEY_ID: z.string().min(1, "RAZORPAY_KEY_ID is required (billing)"),
  RAZORPAY_KEY_SECRET: z.string().min(1, "RAZORPAY_KEY_SECRET is required (billing)"),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(1, "RAZORPAY_WEBHOOK_SECRET is required (billing webhook verification)"),

  // Infra — optional, each already has an in-memory/local fallback. When set
  // it must actually parse as a connection URL: `new Redis(env.REDIS_URL)`
  // throws at import time otherwise, which surfaces as a cryptic "Invalid URL"
  // deep in the build instead of this schema's clear boot error (live incident:
  // the Upstash dashboard's redis-cli snippet pasted in as the value).
  REDIS_URL: z
    .string()
    .refine((v) => {
      try {
        const proto = new URL(v).protocol;
        return proto === "redis:" || proto === "rediss:";
      } catch {
        return false;
      }
    }, "REDIS_URL must be a redis:// or rediss:// connection URL (e.g. rediss://default:TOKEN@host:6379), not a redis-cli command")
    .optional(),

  // Number of trusted reverse-proxy hops in front of the app, used to pick the
  // real client IP out of X-Forwarded-For (proxies append, so the rightmost N
  // entries are trusted). Default 1 (a single proxy, e.g. Hostinger LiteSpeed);
  // raise it if an additional CDN/proxy layer sits in front. See lib/rate-limit.
  TRUSTED_PROXY_COUNT: z.string().optional(),

  // Cron auth — optional at the schema level (missing means the routes stay
  // fail-closed 401, not open; see app/api/cron/*).
  CRON_SECRET: z.string().optional(),
  SOCIAL_REFRESH_SECRET: z.string().optional(),
  ASSET_CLEANUP_SECRET: z.string().optional(),

  // CDN prep seam for the asset bucket (app/dashboard/assets). Unset by
  // default — asset reads fall back to S3 presigned URLs. Once a CloudFront
  // distribution (with an Origin Access Control on the bucket) is
  // provisioned, set this to its domain to serve assets through it instead.
  // NOTE: this alone does not make CloudFront enforce the same per-request
  // expiry/ownership check a presigned S3 URL does — a signed-URL/signed-
  // cookie key group on the distribution is a separate, later step.
  CDN_BASE_URL: z.string().optional(),

  // Render queue driver. Unset/empty = BullMQ (what lib/render-queue.ts has
  // always done — this comment used to claim in-process). A typo used to be
  // silently treated as BullMQ too; now anything else fails boot. The chosen
  // driver is logged at startup (instrumentation.ts).
  RENDER_QUEUE_DRIVER: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(["bullmq", "in-process"]).optional(),
  ),

  // GPU media service (active-speaker detection + NVENC rendering). Optional
  // by design, same as FAL_KEY: absent config means "GPU disabled", and every
  // caller falls back to the CPU/Rekognition path rather than refusing to
  // boot. See lib/gpu-service.ts.
  // How many clips of one AutoClip batch render concurrently. Each render is
  // itself multi-threaded ffmpeg, so this is a small number, not a big one.
  RENDER_CLIP_CONCURRENCY: z.string().optional(),

  GPU_SERVICE_URL: z.string().optional(),
  GPU_SERVICE_TOKEN: z.string().optional(),
  GPU_SERVICE_API_KEY: z.string().optional(),

  // Observability — optional, Sentry disables itself when unset.
  SENTRY_DSN: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  SENTRY_ORG: z.string().optional(),
  SENTRY_PROJECT: z.string().optional(),
  SENTRY_AUTH_TOKEN: z.string().optional(),

  // Optional AI/feature providers — each already shows a "not configured"
  // state at the call site when unset.
  GEMINI_API_KEY: z.string().optional(),
  // (GOOGLE_GEMINI_API_KEY was declared here and read by nothing. Its only
  // consumer, /api/generate/reddit-video-script, went with the 2026-09 product
  // removal; GEMINI_API_KEY above is the live one.)
  ELEVENLABS_API_KEY: z.string().optional(),
  // Verifies app/api/webhooks/elevenlabs/route.ts's elevenlabs-signature
  // header. Optional — unset means that route rejects every request (no
  // secret to verify against), which is the safe default until this is
  // actually registered in the ElevenLabs dashboard. See that route's own
  // doc comment for why whether ElevenLabs Dubbing even sends this webhook
  // is still unconfirmed.
  ELEVENLABS_WEBHOOK_SECRET: z.string().optional(),
  // Fallback speech-to-text provider (lib/transcription.ts) — used only when
  // ElevenLabs Scribe's own retries are exhausted, so transcription (feeding
  // both clip selection and captions) isn't a single-vendor point of failure.
  // Unset = fallback is a no-op, existing ElevenLabs-only behavior unchanged.
  OPENAI_API_KEY: z.string().optional(),
  FAL_KEY: z.string().optional(),
  // Autopilot's animated titles and counters: the name of the graphics worker's
  // Lambda function (graphics-worker/README.md), called with the AWS keys above.
  // Unset = Autopilot keeps its plain text titles and counters.
  AUTOPILOT_GRAPHICS_FUNCTION: z.string().optional(),
  // PiAPI remove-subtitle: the Subtitle Remover's "Anywhere" mode (erases text
  // and fills the background). Unset = that mode is hidden and refused.
  PIAPI_API_KEY: z.string().optional(),
  PEXELS_API_KEY: z.string().optional(),
  // ipinfo.io Lite (free, commercial use allowed, HTTPS) — the country on
  // login history and new-sign-in emails. Unset: no location lookup at all.
  IPINFO_TOKEN: z.string().optional(),
  // Android App Links (AUTH-011): the app's signing-certificate SHA-256
  // fingerprints, comma-separated ("AB:CD:…"): Play App Signing's key and the
  // upload/EAS key. /.well-known/assetlinks.json lists them; empty = no links.
  ANDROID_APP_CERT_SHA256: z.string().optional(),
  // The public business phone number in the Organization structured data
  // (lib/seo/organization.ts), e.g. "+911234567890". Unset: no telephone.
  BUSINESS_TELEPHONE: z.string().optional(),
  JAMENDO_CLIENT_ID: z.string().optional(),
  GIPHY_API_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  // Android OAuth client: also accepted as an ID-token audience by
  // /api/mobile/v1/auth/google (the web client ID is the usual one).
  GOOGLE_ANDROID_CLIENT_ID: z.string().optional(),
  // Expo push service (mobile app notifications). Optional: only needed once
  // "enhanced push security" is turned on for the Expo project.
  EXPO_ACCESS_TOKEN: z.string().optional(),
  EMAIL_HOST: z.string().optional(),
  EMAIL_PORT: z.string().optional(),
  EMAIL_USER: z.string().optional(),
  EMAIL_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  // Resend webhook signing secret ("whsec_…"). Without it the bounce/complaint
  // endpoint rejects everything, which is the correct failure: an unverified
  // webhook could suppress any address an attacker names.
  RESEND_WEBHOOK_SECRET: z.string().optional(),

  // ── Multi-provider email router (lib/email/router) ─────────────────────────
  // OFF unless "true": with it off, sending is exactly the old path (Resend,
  // then SMTP). Turning it off again is the rollback.
  EMAIL_ROUTER_ENABLED: z.string().optional(),
  // Comma-separated priority, e.g. "brevo,ses,resend". Admin → Email can
  // override it at runtime; this is the default for a fresh database.
  EMAIL_PROVIDER_PRIORITY: z.string().optional(),
  EMAIL_FALLBACK_ENABLED: z.string().optional(), // default "true"
  EMAIL_QUOTA_WARNING_PERCENT: z.string().optional(), // default 70
  EMAIL_QUOTA_CRITICAL_PERCENT: z.string().optional(), // default 90
  // Brevo (transactional API v3). Sender defaults to EMAIL_FROM.
  BREVO_API_KEY: z.string().optional(),
  BREVO_SENDER_EMAIL: z.string().optional(),
  BREVO_SENDER_NAME: z.string().optional(),
  // Brevo webhooks carry no signature: the webhook is created with a bearer
  // token (or Basic auth) and the route compares it to this.
  BREVO_WEBHOOK_SECRET: z.string().optional(),
  // Amazon SES (API v2). Setting SES_REGION is what turns it on. It uses the
  // AWS_* keys above unless a dedicated pair is set here. Sender defaults to EMAIL_FROM.
  SES_REGION: z.string().optional(),
  SES_ACCESS_KEY_ID: z.string().optional(),
  SES_SECRET_ACCESS_KEY: z.string().optional(),
  SES_SENDER_EMAIL: z.string().optional(),
  SES_SENDER_NAME: z.string().optional(),
  // Configuration set that publishes delivery events to the SNS topic below;
  // /api/webhooks/ses accepts messages from that topic only.
  SES_CONFIGURATION_SET: z.string().optional(),
  SES_SNS_TOPIC_ARN: z.string().optional(),
  // Resend sender override; EMAIL_FROM stays the default so nothing changes.
  RESEND_FROM_EMAIL: z.string().optional(),
  // Where images in email are loaded from. Split from NEXT_PUBLIC_APP_URL on
  // purpose — links must follow the deployment, but a staging or preview build
  // still needs the logo to resolve to a host a mail client can reach.
  EMAIL_ASSET_BASE_URL: z.string().optional(),

  // Social-account OAuth token encryption (lib/encryption.ts). Required in
  // production; falls back to a JWT_SECRET-derived key in dev.
  SOCIAL_TOKEN_KEY: z.string().optional(),

  // Audit-log hash-chain key (lib/admin/audit.ts). Optional: falls back to a
  // key derived from JWT_SECRET. Set it explicitly before ever rotating
  // JWT_SECRET, or rows chained under the old key will read as tampered.
  AUDIT_HMAC_KEY: z.string().optional(),

  // Read directly via process.env at their call sites (utils/ffmpeg-render.ts
  // resolves the binary before anything else loads; lib/pipeline-metrics.ts
  // is a kill switch) — listed here so the schema is the full inventory.
  CLIPIRO_FFMPEG_PATH: z.string().optional(),
  PIPELINE_METRICS: z.string().optional(), // "off" disables
  // yt-dlp network settings (lib/ytdlp.ts), read per call. YTDLP_COOKIES_B64 is
  // base64 of a Netscape cookies.txt from a logged-in throwaway account — gets
  // past YouTube's datacenter "not a bot" wall and Instagram's login wall.
  // YTDLP_PROXY: http(s)://user:pass@host:port or socks5://… (residential).
  YTDLP_COOKIES_B64: z.string().optional(),
  YTDLP_PROXY: z.string().optional(),
  // Meta (Facebook/Instagram) OAuth — social account linking.
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  // "true" once Meta App Review has approved instagram_content_publish and
  // pages_manage_posts: Instagram/Facebook posts then go out automatically
  // instead of being the person's turn (lib/social/meta-publish.ts).
  META_PUBLISH_ENABLED: z.enum(["true", "false"]).optional(),
  // Meta Pixel + Conversions API (lib/meta-pixel.ts, lib/meta-capi.ts). The
  // Pixel id is public and inlined at build time; the CAPI token is a secret
  // from Events Manager → dataset → Settings → Conversions API.
  NEXT_PUBLIC_META_PIXEL_ID: z.string().optional(),
  META_CAPI_ACCESS_TOKEN: z.string().optional(),
  /** Events Manager → Test events code, e.g. TEST12345. Unset in normal running. */
  META_CAPI_TEST_EVENT_CODE: z.string().optional(),
  // Competitor tracking public-data vendor (pay-as-you-go). Feature is hidden
  // until the key is set; the monthly budget hard-caps vendor spend.
  SCRAPECREATORS_API_KEY: z.string().optional(),
  SOCIAL_COMPETITOR_MONTHLY_BUDGET: z.string().optional(), // vendor requests/month, default 300
  // Self-contained BullMQ scheduler for social-account refresh — off by
  // default; see lib/social/refresh-queue.ts.
  SOCIAL_REFRESH_DRIVER: z.string().optional(),
  SOCIAL_REFRESH_INTERVAL_MIN: z.string().optional(),
  // Posting caps (docs/mobile/SCHEDULING.md D5). YouTube uploads across ALL
  // users per Pacific day: each costs 1,600 of the Google project's 10,000
  // daily quota units, so default 6 until the quota increase. Raise with it.
  SOCIAL_YOUTUBE_DAILY_UPLOADS: z.string().optional(),
  // Posts one person can create per 24 h (one per account posted to), default 10.
  SOCIAL_POSTS_PER_USER_DAY: z.string().optional(),
  // Render worker concurrency — defaults to 2 (lib/render-queue.ts).
  RENDER_CONCURRENCY: z.string().optional(),

  // Ceiling on total cloned voices across ALL Clipiro users combined — the
  // ElevenLabs account (and its voice-slot limit) is shared, not per-user.
  // Default is conservative; raise to match the actual ElevenLabs plan's
  // real limit (utils/elevenlabs.ts).
  ELEVENLABS_MAX_VOICE_SLOTS: z.string().optional(),
  // "true" turns on voice cloning in the app (mobile Phase 12.2, decision P1 A).
  // Off until the ElevenLabs plan allows Instant Voice Cloning (the free tier doesn't).
  VOICE_CLONING_ENABLED: z.string().optional(),

  // Custom/cloned ElevenLabs voice IDs — each falls back to a stock voice
  // when unset (utils/voice-ids.ts).
  ELEVENLABS_VOICE_WILLIAM: z.string().optional(),
  ELEVENLABS_VOICE_ADAM: z.string().optional(),
  ELEVENLABS_VOICE_DANDAN: z.string().optional(),
  ELEVENLABS_VOICE_CHARLIE: z.string().optional(),
  ELEVENLABS_VOICE_CLYDE: z.string().optional(),
  ELEVENLABS_VOICE_DANIEL: z.string().optional(),
  ELEVENLABS_VOICE_DAVE: z.string().optional(),
  ELEVENLABS_VOICE_ETHAN: z.string().optional(),
  ELEVENLABS_VOICE_FIN: z.string().optional(),
  ELEVENLABS_VOICE_HARRY: z.string().optional(),
  ELEVENLABS_VOICE_JOSH: z.string().optional(),
  ELEVENLABS_VOICE_LIAM: z.string().optional(),
  ELEVENLABS_VOICE_MATTHEW: z.string().optional(),
  ELEVENLABS_VOICE_PATRICK: z.string().optional(),
  ELEVENLABS_VOICE_SAM: z.string().optional(),
  ELEVENLABS_VOICE_THOMAS: z.string().optional(),
  ELEVENLABS_VOICE_NATASHA: z.string().optional(),
  ELEVENLABS_VOICE_ALICE: z.string().optional(),
  ELEVENLABS_VOICE_ARIA: z.string().optional(),
  ELEVENLABS_VOICE_BELLA: z.string().optional(),
  ELEVENLABS_VOICE_CHARLOTTE: z.string().optional(),
  ELEVENLABS_VOICE_ELLI: z.string().optional(),
  ELEVENLABS_VOICE_EMILY: z.string().optional(),
  ELEVENLABS_VOICE_FREYA: z.string().optional(),
  ELEVENLABS_VOICE_GRACE: z.string().optional(),
  ELEVENLABS_VOICE_MATILDA: z.string().optional(),
  ELEVENLABS_VOICE_RACHEL: z.string().optional(),
  ELEVENLABS_VOICE_SARAH: z.string().optional(),
  ELEVENLABS_VOICE_SERENA: z.string().optional(),
  ELEVENLABS_VOICE_AMIR1: z.string().optional(),
  ELEVENLABS_VOICE_AMIR2: z.string().optional(),
  ELEVENLABS_VOICE_SPONGEBOB: z.string().optional(),

  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  // The admin console's own origin, e.g. https://admin.clipiro.com — routed by
  // Host in proxy.ts (lib/admin-host.ts). Unset: /admin stays on the main site.
  ADMIN_ORIGIN: z.union([z.literal(""), z.string().url()]).optional(),
  NEXT_PUBLIC_DISCORD_INVITE_URL: z.string().optional(),
  NEXT_PUBLIC_INSTAGRAM_URL: z.string().optional(),
  NEXT_PUBLIC_FACEBOOK_URL: z.string().optional(),
  NEXT_PUBLIC_LINKEDIN_URL: z.string().optional(),
  NEXT_PUBLIC_X_URL: z.string().optional(),
  NEXT_PUBLIC_YOUTUBE_URL: z.string().optional(),
});

export function validateEnv(): void {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  // Non-fatal entropy floor: surface a weak signing secret without refusing to
  // boot. A hard length requirement in the schema above would take down any
  // live deploy whose secret predates this check; a warning flags it so it can
  // be rotated to a 256-bit (>=32 char) random value on the next deploy.
  if ((process.env.JWT_SECRET ?? "").length < 32) {
    console.warn("[env] JWT_SECRET is shorter than 32 characters — rotate it to a 256-bit random value.");
  }
  // lib/encryption.ts refuses to encrypt or decrypt social OAuth tokens in
  // production without a valid key, but only on first use — so a deploy that
  // lost it booted fine and broke Social Tracker linking later. Said loudly at
  // boot instead; not fatal, because nothing else in the app needs it.
  if (process.env.NODE_ENV === "production") {
    const key = process.env.SOCIAL_TOKEN_KEY;
    if (!key || Buffer.from(key, "base64").length !== 32) {
      console.error("[env] SOCIAL_TOKEN_KEY is missing or not a base64 32-byte key — Social Tracker account linking and syncing will fail.");
    }
  }
}

/**
 * Every validated var as a typed property, so call sites read `env.X`
 * instead of scattering raw `process.env.X` (and a typo'd var name is a
 * TypeScript error instead of a silent `undefined`). Parsed eagerly at
 * import time with the same schema `validateEnv()` uses — in the running
 * server this is a no-op re-check (instrumentation.ts already called
 * `validateEnv()` at boot), so it throws the same descriptive error, just
 * the moment something imports this module rather than only at boot.
 *
 * A var read via `process.env.X` that ISN'T in `schema` above is either dead
 * code or a schema gap — add it to the schema (required or `.optional()`)
 * rather than reading around this file.
 */
export const env: z.infer<typeof schema> = schema.parse(process.env);
