# Clipiro Android — API Integration

Date: 2026-12-05. Every **existing** endpoint below was read from `app/api/mobile/v1/**/route.ts` **[V]**. Endpoints marked **PROPOSED** don't exist yet. Request and response shapes live in `packages/shared/src/schemas/*.ts`, which both the server and the app parse with zod. That shared package is the contract, so this document doesn't repeat every field.

## 1. Architecture

```mermaid
flowchart LR
  App[Android app] -- "Bearer access token (1 h)" --> P[proxy.ts\n/api/* gate]
  P --> M["/api/mobile/v1/* route"]
  M -- "parseBody(zod)" --> M
  M -- "callWeb / callWebForm\n(asMobileSession)" --> W["existing web route\n(app/api/...)"]
  M -- direct --> L["lib/mobile/*.ts builders"]
  W --> LIB["lib/* (credits, minutes,\nautoclip-start, tools, notify)"]
  L --> LIB
  LIB --> DB[(Postgres / Prisma)]
  LIB --> Q[queues → AI providers]
  App -- presigned PUT/GET --> S3[(S3 private)]
```

**Design rules already in place [V]:**

- **Versioned prefix.** Everything lives under `/api/mobile/v1`. A breaking change goes to `/v2`, and `v1` stays alive for as long as installed builds still call it.
- **Wrap, don't fork.** Mobile routes call the web route handlers through `lib/mobile/http.ts` (`callWeb`, `callWebForm`, `asMobileSession`). Validation, rate limits, emails, credit charging and refunds therefore stay in one place.
- **Error contract.** Errors are `{ error: string, code?: string, fields?: Record<string,string> }` and every response sets `Cache-Control: no-store`. Codes seen in the code:

| Code | Status |
|---|---|
| `invalid_request` | 400 |
| `unauthorized` | 401 |
| `insufficient_credits` / `insufficient_minutes` | 402 |
| `subscription_required` | 402 |
| `plan_required` (+ `requiredTier`) | 403 |
| `cannot_resume` | 409 |
| `cloning_unavailable` | 503 |
| rate limit | 429 |

- **User-safe messages.** `appSafeMessage` strips "Upgrade…" sales wording from web errors, because the app must not steer people to purchases.
- **Ownership.** Every builder queries with `where: { userId }`. Media URLs are presigned at read time (`resignMediaUrl`).
- **Pagination.** Lists use cursors: `?cursor=<lastId>`, and the response carries `nextCursor` (projects, clips, assets, activity).
- **App behaviour.** TanStack Query never retries a 4xx and refetches when the app returns to the foreground. Job polling intervals are set in `src/lib/poll.ts`.

## 2. Authentication

| Endpoint | Method | Auth | Rate limit | Notes |
|---|---|---|---|---|
| `auth/signup` | POST | none | web route's limit (via `callWeb`) | Sends the OTP email (multi-provider router) |
| `auth/signup/verify` | POST | none | web route's limit | OTP → access + refresh tokens |
| `auth/signup/resend` | POST | none | web route's limit | Cooldown |
| `auth/login` | POST | none | web route's limit | May answer "verify email" or "2FA required" |
| `auth/login/verify-email`, `auth/login/resend` | POST | none | web route's limit | — |
| `auth/2fa` | POST | pending-login token | web route's limit | TOTP or recovery code |
| `auth/google` | POST | Google ID token | web route's limit | Links to an existing account by email |
| `auth/refresh` | POST | refresh token | **120 / 15 min per IP** | Rotating refresh token; reuse ⇒ revoke |
| `auth/logout` | POST | Bearer | — | Revokes the refresh token and deletes the session's `DeviceToken` rows |
| `auth/forgot-password` | POST | none | web route's limit | Email link opens the web `/reset-password` |
| `auth/reactivate` | POST | — | — | Undo a deactivation |
| `me/step-up-code` | POST | Bearer | — | Code for sensitive actions (delete) |
| `me/deactivate` | POST | Bearer + step-up | — | Account deletion (anonymises accounts with purchases) |

## 3. Endpoint matrix (existing)

"RL" is the explicit `withRateLimit` value in the mobile route as limit/seconds. A dash means the wrapped web route's own limit applies.

| Feature | Endpoint | Methods | RL | Android uses it | Required change |
|---|---|---|---|---|---|
| Account | `me` | GET, PATCH | 120/60 | ✅ | — |
| Settings | `me/settings` | GET, PATCH | — | ✅ | — |
| Activity (credits/minutes ledger) | `me/activity` | GET | 60/60 | ✅ | — |
| Brand kit | `me/brand-kit` | GET, PUT | — | ✅ | — |
| Home | `home` | GET | 120/60 | ✅ | Add `announcements[]` (P2) |
| Plans | `plans` | GET | — | ✅ (display) | — |
| Tools | `tools` | GET | — | ✅ | Add `photo-edit`, `brainstormer` screens' ids when built |
| Projects | `projects` | GET (q, sort, drafts, cursor) | 120/60 | ✅ | Add `status=processing\|failed` filter if missing |
| Project | `projects/[id]` | GET, PATCH, DELETE | — | ✅ | PATCH `title` for rename (check it is accepted) |
| Bulk delete | `projects/delete`, `clips/delete` | POST (≤50) | 30/60 | ✅ | — |
| Editor document | `projects/[id]/editor` | GET, PUT (versioned) | — | ✅ | Must keep unknown fields (EDIT-008) |
| New editor project | `editor/projects` | POST | 20/60 | ✅ | — |
| Export → Asset | `projects/[id]/export/asset` | POST | — | ✅ | Add `resolution: "4k"` (P2) |
| Clips | `clips` | GET (aspect, favorites, q, cursor) | 120/60 | ✅ | — |
| Clip | `clips/[id]` | GET, PATCH (star/title), DELETE | — | ✅ | — |
| Clip download | `clips/[id]/download` | GET → signed URL | 60/300 | ✅ | — |
| Clip retry | `clips/[id]/retry` | POST | — | ✅ | — |
| Assets | `assets`, `assets/[id]`, `assets/[id]/archive`, `assets/storage`, `assets/folders(/[id])` | GET/PATCH/DELETE/POST | assets 120/60 | ✅ | — |
| Uploads (S3 multipart) | `uploads` (init) → `uploads/part-urls` → PUT parts to S3 → `uploads/complete`; `uploads/abort` | POST | part-urls 60/60 | ✅ | Accept `durationSec` from the Assets screen |
| Jobs: start | `jobs` | POST (`type`: autoclip, export, ai-image, voiceover, enhance-speech, vocal-remover, voice-changer, background-remover, face-swap, subtitle-remover) | — (wrapped routes: auto-clip 10/60) | ✅ | **Add AutoClip fields** (§5.1); add `photo-edit`, `clip-dub`, `auto-edit`, `brainstorm` |
| Jobs: status | `jobs/[id]` (`gen_…`, `run_…`, `exp_…`) | GET | 240/60 | ✅ | Add `cancelled` / `expired` (§4) |
| Prompt enhance | `tools/enhance-prompt` | POST | — | ✅ | — |
| Editor captions | `editor/captions` | POST | — | ✅ | — |
| Editor AI text | `editor/ai-text` | POST | — | ✅ | — |
| Stock media | `editor/stock`, `editor/stock/import` | GET, POST | — | ✅ | — |
| Voices | `voices` | GET | — | ✅ | — |
| Cloned voices | `voices/cloned(/[id])` | GET, POST, PATCH, DELETE | POST 5/3600 | ✅ (off) | — |
| Notifications | `notifications`, `notifications/unread-count`, `notifications/[id]/read`, `notifications/read-all` | GET, POST | 120/60, 240/60 | ✅ | — |
| Push device | `devices` | POST, DELETE | 30/3600 | ✅ | — |
| Analytics | `events` | POST | 60/60 | ✅ | Add `client` dimension server-side (§6) |
| Support | `support/contact` | POST | 5/3600 | ✅ | — |
| Billing | `billing/cancel`, `billing/resume`, `billing/invoices(/[id](/pdf))` | POST, GET | — | ✅ | — |
| Assistant | `assistant/messages` | GET, POST (NDJSON stream), DELETE | (daily cap 20/200) | ✅ | Add report endpoint (§5.3) |
| Social | `social/accounts(/[id](/audience\|/platform\|/sync))`, `social/connect/[provider]`, `social/connect/complete`, `social/overview`, `social/summary`, `social/analytics`, `social/content`, `social/competitors(/[id])`, `social/reports(/[id]/download)`, `social/share-links(/[id])`, `social/export`, `social/captions`, `social/posts(/[id](/retry\|/link))` | various | 60/60 on reads | ✅ | — |

Not called by the app through `/mobile/v1` today, but existing on the web (reusable through `callWeb`):

- `app/api/auto-edit/**`
- `app/api/tools/{photo-edit,brainstormer,video-compressor,mp3-converter,audio-balancer}`
- `app/api/editor/ai/{dub,remove-subtitles,reframe,broll,upscale,enhance-colour,remove-background,generate-image,translate-captions,voiceover,copilot,jobs}`
- `app/api/caption-templates`
- `app/api/clip-collections`

## 4. Async job lifecycle

Today `jobStatusSchema = queued | running | done | failed` **[V]**. Upload and download state lives on the phone (upload store, gallery save). This is the proposed full lifecycle, keeping the server enum backwards compatible:

```mermaid
stateDiagram-v2
  [*] --> Created: phone picks source
  Created --> Uploading: init multipart
  Uploading --> Uploading: part done (resume point)
  Uploading --> Failed: abort / file gone
  Uploading --> Queued: uploads/complete + POST /jobs
  Queued --> Processing: worker picks (server 'running')
  Processing --> Completed: server 'done'
  Processing --> Failed: server 'failed' (+ reason, refund)
  Queued --> Cancelled: PROPOSED POST /jobs/:id/cancel
  Processing --> Cancelled: PROPOSED (if stage allows)
  Completed --> Downloaded: phone saved/shared (local only)
  Completed --> Expired: PROPOSED (render purged by retention)
  Failed --> Queued: retry (clips/:id/retry or new POST /jobs with new key)
  Cancelled --> [*]
  Downloaded --> [*]
  Expired --> [*]
```

| State | Owner | Exists | Notes |
|---|---|---|---|
| Created, Uploading | Phone (`uploadStore`, persisted) | ✅ | Survives app kill; resumes from the last confirmed part on return |
| Queued, Processing (`running`), Completed (`done`), Failed | Server | ✅ | Stale-job sweep cron reconciles lost tool jobs (Phase 5.5) |
| Cancelled | Server | ❌ PROPOSED | `POST /jobs/:id/cancel`: refund if not started |
| Expired | Server | ❌ PROPOSED | When the output was purged; the app shows "Render again" |
| Downloaded | Phone | ✅ (implicit) | Not reported to the server |

**Leaving and coming back:** the job ID is stored on the project, so opening Projects or the push deep link shows the current server state. Nothing depends on the app staying open **[V in design]**.

**Idempotency:** `POST /jobs` takes `idempotencyKey`, which is passed to the web routes (`app/api/mobile/v1/jobs/route.ts:202,232,241`). AutoClip is also protected by the project claim (`status in [draft, failed]` → `analyzing`). The app makes one key per Generate tap and reuses it on network retries.

**Refunds:** credits and minutes are charged on the server and refunded on failure (`refund:*` ledger reasons, `lib/mobile/account.ts:149`).

## 5. Missing or changed APIs (PROPOSED)

### 5.1 AutoClip parity (P0)

Extend `autoClipSettingsSchema` in `packages/shared/src/schemas/create.ts`:

- `aspectRatio` adds `"4:5"`;
- add `zoomStyle` (enum from `ZOOM_STYLES`);
- add `aiVideoBroll: boolean`;
- add `animatedCaptions: boolean`;
- add `facecamBox: {x,y,w,h} | null`.

Pass them through `startAutoClip` in `app/api/mobile/v1/jobs/route.ts`. The web side (`lib/autoclip-create-input.ts`) already accepts them, so **no new endpoint is needed**: it's a schema change plus the `create.test.ts:36` update.

### 5.2 New job types (P1)

| Type | Wraps | Body |
|---|---|---|
| `photo-edit` | `app/api/tools/photo-edit` | `assetId`, `instruction`, `modelId?`, `idempotencyKey` |
| `brainstorm` | `app/api/tools/brainstormer` | `niche`, `platform?` (synchronous; returns ideas) |
| `clip-dub` | web clip dub route | `clipId`, `language`, `idempotencyKey` |
| `auto-edit` | `app/api/auto-edit` | `assetIds[]`, `templateId`, options, `idempotencyKey` |
| `editor-ai` | `app/api/editor/ai/{dub,remove-subtitles,voice-changer}` | `projectId`, `clipId`, `op` |

### 5.3 AI content reporting (P0, Play policy)

`POST /api/mobile/v1/reports`, with body `{ target: "asset" | "generation" | "assistant_message", id, reason: enum, note? }`:

- writes to the existing admin content-review queue (`lib/admin/content-review.ts`);
- rate limit 20/day per user;
- returns `202`.

### 5.4 Job control (P1)

- `POST /jobs/:id/cancel`
- add `cancelled` and `expired` to `jobStatusSchema`. Older apps treat unknown values as `failed`, so add a test for that fallback.

### 5.5 Notifications (P1)

New `NotificationType`s in `PUSH_TYPES`, each with an `appHref` and a phone toggle:

- `credits_low`, `minutes_low`
- `subscription_renewing`, `subscription_expired`
- `upload_complete`

### 5.6 Play Billing (P2, only if D1 = B/C)

- `POST /billing/play/verify` with `{ productId, purchaseToken }`, verified through the Google Play Developer API. Grants are idempotent on `purchaseToken`.
- `POST /api/webhooks/google-play` for RTDN (renew, cancel, expire, void/refund → reverse grant).
- `Purchase.provider = "google_play"`. **The same `CreditTransaction` / `MinuteTransaction` ledger.**

### 5.7 Analytics `client` dimension (P1)

Record `client: "android" | "web"` on `UserEvent` / `LoginEvent` and on `Project` / `Generation` creation. Derive it server-side from the auth path (a mobile Bearer token means `android`), never from a client claim used for money.

## 6. Upload and download mechanics

- **Upload:** S3 multipart. Parts are uploaded straight to S3 with presigned part URLs and are never streamed through Hostinger. S3 CORS allows PUT and exposes ETag (fixed in Oct). The phone keeps `{uploadId, key, parts[]}` in a persisted store, retries a failed part 3×, and aborts on cancel. The server's `PendingUpload` rows are swept.
- **Download:** `clips/[id]/download` returns a short-lived presigned URL. The phone downloads to cache and then saves to the gallery or shares. Invoice PDFs use `File.downloadFileAsync` with the Bearer header.
- **Retries:** GET and polls use TanStack Query defaults with no retry on 4xx. POSTs are retried only when they carry an idempotency key.
