# Clipiro Android — Testing and Release

Date: 2026-12-05. This extends `docs/mobile/QA.md` and `docs/mobile/RELEASE.md`. Read those for the existing CI audits and the release blocker history.

## 1. Test layers

| Layer | Exists today | Tool | Add |
|---|---|---|---|
| Unit and screen tests (app) | ✅ 21 suites, 274 tests, all passing on 2026-12-05 | Jest + RNTL 13 + expo-router `renderRouter`; `src/test/mockServer.ts` serves fixtures as the API | Tests for each new field, screen and sheet |
| Accessibility audit | ✅ `a11y.audit.test.tsx` (51 screens: role, name, 44 pt) | Jest | New screens get added to it |
| State audit (offline / empty / error) | ✅ `states.audit.test.tsx` | Jest | New screens |
| Token contrast and drift | ✅ `packages/shared` `tokens.test.ts`, `lib/mobile-tokens.test.ts` | Jest / vitest | — |
| Contract (shared schemas) | ✅ `lib/mobile-*-schema.test.ts`, `packages/shared/**/*.test.ts` | vitest / jest | AutoClip fields; `reports`; new job types |
| Server API | ✅ `lib/mobile/*.test.ts`, `app/api/mobile/v1/auth-coverage.test.ts` (every route requires auth) | vitest | `reports`, `jobs/:id/cancel`, Play Billing |
| End to end on device | ⚠️ 2 Maestro flows written, **never run** | Maestro | Share-receive, report, dub, offline upload resume |
| Manual device QA | ❌ owed (QA.md §6) | Checklist below | — |
| Performance | ❌ | Android vitals, Sentry performance, `adb shell am start -W`, Perfetto | Targets in §4 |
| Security | Partial (auth coverage test) | MobSF static scan of the AAB, manual IDOR checks | §5 |

The CI `mobile` job runs typecheck, lint, cold jest (`--ci --no-cache`), `expo-doctor`, and `expo export --platform android`.

## 2. Device matrix (minimum)

| Tier | Example | Android | Why |
|---|---|---|---|
| Budget | 4 GB RAM, Helio G-series / Snapdragon 4-series | 12–13 | Memory pressure, slow storage, aggressive OEM battery killers (Xiaomi, Realme, Vivo are common in India) |
| Mid-range | 6–8 GB, Snapdragon 6/7-series | 14–15 | The main audience |
| Flagship | Pixel 8+ / Galaxy S | 16 | Latest OS behaviour: edge-to-edge, predictive back, notification permission |
| Emulator | Pixel_7 AVD API 35 (already set up) | 15 | Fast loops; **avoid** the API 36 16 KB-page image (hung on boot in October) |

## 3. Acceptance tests for the major requirements

The format follows the PRD prompt. Each one covers positive, negative and edge cases.

### AUTO-001 / 002: Upload a long video

**User story.** As a creator, I want to upload a long video from my phone so that Clipiro can make short clips automatically.

**Acceptance criteria:**

- [ ] I can pick an MP4, MOV or WebM through the system picker. Other types are refused with the reason.
- [ ] The file is checked against my plan (size and hours) **before** upload. Starter over 1 GB → "Your Starter plan's 1 GB limit…" (`uploadProblem`).
- [ ] Estimated Clip Minutes and my balance appear before Generate.
- [ ] Upload progress is visible as a percentage per file.
- [ ] Killing the app mid-upload and reopening it resumes from the last completed part. No restart from 0.
- [ ] Airplane mode mid-upload pauses the upload with a "Waiting for network" message, then resumes.
- [ ] One Generate tap creates exactly one job. A double tap or network retry creates no second job and no second charge.
- [ ] The finished project appears on the phone **and** on clipiro.com under the same account.

**Edge cases:** file deleted from the gallery mid-upload (clear error and abort the multipart upload); 0-byte file; a 4-hour video on a 2-hour plan; storage full on the phone (upload needs no local copy); token expiry during the upload (refresh, continue).

### AUTO-008…011: Web-parity options

- [ ] 4:5 produces 1080×1350 clips.
- [ ] Gaming + facecam box puts the picked facecam region in the layout.
- [ ] Zoom style changes the zoom motion, matching the web output for the same source and settings.
- [ ] The AI B-roll switch shows its price and plan rule. Turned on, the clips contain B-roll.
- [ ] Animated captions are refused with a plan gate (no buy button) for Starter.
- [ ] Request bodies equal the web's for the same settings (contract test).

### AUTO-013: Leave and return

- [ ] After Generate I can close the app. The push arrives when it's done and opens the project.
- [ ] With notifications denied, opening the app shows the finished project in Continue and Projects.
- [ ] A failed run shows the reason and "Minutes returned", and the ledger has the refund row.

### AUTO-021: Face-safe reframing (quality)

- [ ] On the 20-video test set (6 podcasts with 2–3 speakers, 4 interviews, 4 walking vlogs, 3 gaming with facecam, 3 no-face screen recordings), ≥95% of sampled frames where someone is speaking have that face fully inside the 9:16 frame.
- [ ] No-face videos fall back to center or fit without errors.
- [ ] No camera jumps of more than 15% of the frame width between adjacent frames, except at deliberate cuts.

### AUTH-005 / 007: Google sign-in and sessions

- [ ] Google sign-in with an email that already has a web account opens that account. There's no duplicate.
- [ ] The release build signs in, which proves the Play app-signing SHA-1 is registered.
- [ ] After 1 h idle, the next action refreshes silently. After 60 days, or once the refresh token is revoked, the app goes to Login with a message.
- [ ] Logging out on the phone stops pushes to that phone.

### EDIT-001 / 008: Editor round-trip

- [ ] A project edited on the web with keyframes, colour and an overlay, then trimmed on the phone and saved, still shows the keyframes, colour and overlay on the web.
- [ ] Two devices editing at once: the second save gets a version conflict and is asked to reload. No silent overwrite.

### TOOL-002: Report AI output

- [ ] Every AI asset, tool result and Assistant reply has Report within 2 taps.
- [ ] The report appears in `/admin/content/review` with the asset linked.
- [ ] Rate limit: the 21st report in a day gets a polite refusal.

### BILL-001…004: Read-only billing

- [ ] No price, pack or buy button anywhere in the app. Automated by grepping rendered screens for currency symbols in the state audit.
- [ ] A web upgrade appears in the app after pull-to-refresh.
- [ ] Cancel, then resume, works. Resuming after the period ended returns `cannot_resume`, shown as a neutral message.

### Payment tests (only if M4 builds Play Billing)

- [ ] License-tester purchase grants exactly once, even if the app is killed before acknowledging. The server acknowledges.
- [ ] RTDN renew extends the plan. Cancel keeps access until the period ends. A refund (voided) reverses the grant.
- [ ] A Razorpay subscriber can't buy a Play subscription, and the reverse.

### Cross-platform sync

- [ ] Star a clip on the phone and it shows starred on the web, and the reverse.
- [ ] Delete a project on the web and it's gone from the phone after refresh (404 handled gracefully).
- [ ] The balance spent on the web is reflected on the phone's Home within one refresh.

## 4. Performance targets (proposed, not measured)

| Metric | Budget device | Mid-range | How measured |
|---|---|---|---|
| Cold start to interactive Home | ≤ 4.0 s | ≤ 2.5 s | `adb shell am start -W` + Sentry app start |
| Warm start | ≤ 1.5 s | ≤ 1.0 s | same |
| Screen data visible (cached) | ≤ 300 ms | ≤ 200 ms | Sentry spans |
| Screen data visible (network, 4G) | ≤ 1.5 s | ≤ 1.0 s | Sentry spans |
| List scroll | ≥ 50 fps | ≥ 55 fps | Perfetto / GPU profile |
| Clip preview first frame | ≤ 1.5 s | ≤ 1.0 s | Sentry span |
| Memory (Home + Projects) | ≤ 250 MB | ≤ 300 MB | `dumpsys meminfo` |
| Crash-free sessions | ≥ 99.5% | ≥ 99.5% | Play vitals / Sentry |
| ANR rate | < 0.47% | < 0.47% | Play vitals (bad-behaviour threshold) |
| Download size | ≤ 40 MB | — | Play Console |
| Upload throughput | ≥ 90% of a raw-PUT baseline on the same network | — | Manual |

**Resilience cases to test:**

- slow network (Android emulator "GPRS / EDGE" profiles);
- interrupted upload;
- process death (Developer options: "Don't keep activities");
- low storage;
- rotation (the app is portrait-locked, so verify nothing breaks when the OS forces it);
- expired session;
- server 5xx and per-feature maintenance mode (switched from admin Ops; must show a clear message, not a crash).

## 5. Security tests

| Area | Test |
|---|---|
| Secrets | MobSF and `strings` on the AAB: no API keys besides public ones (Google web client ID, Sentry DSN, Expo project ID are public by design) |
| Token storage | Tokens are only in SecureStore. `allowBackup=false`. No tokens in logs or Sentry breadcrumbs |
| IDOR | With user A's token, request user B's project, clip, asset, job and post IDs: every one returns 404 or 403 |
| Rate limits | OTP resend, login, `support/contact`, `voices/cloned`, `refresh`: limits enforced |
| Credit integrity | Replay `POST /jobs` with the same `idempotencyKey` 20× in parallel: one job, one charge |
| Refunds | A forced provider failure produces a refund row; the balance is restored |
| Upload safety | Content-type spoofing (an .exe renamed .mp4) is refused by the server probe; moderation runs on app uploads |
| Deep links | `clipiro://` links can't trigger state-changing actions without a confirmation screen |
| Account deletion | After delete: tokens revoked, devices removed, login refused; purchase accounts anonymised |
| Logs | Sentry `sendDefaultPii: false`; no emails or prompts in breadcrumbs |

## 6. Google Play release checklist

Researched 2026-12-05. Sources are at the end of this section.

| Item | Requirement | Current state | Action |
|---|---|---|---|
| Android App Bundle | AAB for new apps | ✅ `eas.json` production `buildType: app-bundle` | — |
| Application ID | Unique and permanent | ✅ `com.clipiro.app` | Confirm before the first upload. It can never change |
| App signing | Play App Signing (Google holds the app key; EAS holds the upload key) | ⚠️ Not set up | First EAS production build creates the upload key → enrol in Play App Signing |
| Target SDK | **New apps and updates must target API 36 (Android 16) from 31 Aug 2026** | ✅ targetSdk 36 (RN 0.86) | — |
| Min SDK | — | minSdk 24 (Android 7) | **Recommend 26**: drops <1% of devices [A], simplifies media and notification code. Optional |
| 16 KB page size | Required for native libs on new Android devices | Unverified | Check the "16 KB" warning in the Play Console pre-launch report; Expo 57 libs should comply [A] |
| Play Billing | Digital goods sold in-app must use Play Billing (India allows alternative billing alongside, fee −4 points) | ✅ No in-app sales (read-only) | Keep all prices and buy CTAs out (BILL-003) |
| Data safety form | Declare collected data | ⚠️ Draft in `RELEASE.md` | Fill it from that draft: email, name, user content (videos, audio, images), app interactions (counts), crash logs, device IDs (push token) |
| Privacy policy | Public URL, matches behaviour | ✅ `clipiro.com/privacy` has the Android section + `youtube.upload` (verified 2026-12-05) | — |
| Account deletion | In-app path + web link | ✅ You → Settings → Delete; `clipiro.com/delete-account` (200) | — |
| Content rating | IARC questionnaire | ⚠️ Not done | User-generated content, AI generation, no gambling → likely Teen / PEGI 12 [A] |
| AI-generated content policy | In-app report/flag without leaving the app; block restricted content (non-consensual intimate imagery, etc.); reviewers get premium access | ❌ No in-app report | **SEC-T3 (P0)**; give review a funded test account |
| Photo and video permissions | `READ_MEDIA_VIDEO` only for core broad-access need, with a declaration | ⚠️ Declared via expo-media-library (album save) | **D4**: drop it, or file the declaration |
| Other permissions | Least privilege | ✅ Camera, mic, overlay, images, audio, media location blocked in `app.json` | Re-check the merged manifest of the first AAB |
| Foreground service types | Declare if used | ✅ None used | — |
| Notifications | POST_NOTIFICATIONS runtime prompt | ✅ expo-notifications | Ask at the first Generate |
| YouTube | `youtube.upload` OAuth verification; quota increase | ⚠️ Pending | Submit both now |
| Copyright | No downloaders; link import policy | ✅ Downloaders excluded; ⚠️ YouTube links (D3) | Apply D3 |
| Developer account | Organisation account (no 14-day / 12-tester closed test required for orgs) | ⚠️ Confirm the account type | If it's a **personal** account created after Nov 2023, a 12-tester closed test for 14 days is mandatory |
| Store listing | Name, short (80) and full (4,000) description, icon 512², feature graphic 1024×500, ≥2 phone screenshots (recommend 6–8), category Video Players & Editors | ❌ | REL-T6 |
| Internal testing | Up to 100 testers, minutes to publish | ⚠️ `eas submit` targets internal as a draft | ≥7 days, ≥5 testers |
| Closed testing | Required for new personal accounts (see above) | — | If needed |
| Production | Staged rollout | — | 10% → 25% → 50% → 100% over ~7 days, pausing if crash-free < 99.5% or ANR > 0.47% |
| Crash and ANR monitoring | Play vitals + Sentry | 🔧 Sentry needs a DSN | REL-T3 |
| Updates and rollback | — | ✅ EAS Update (fingerprint runtime) for JS fixes; native fixes need a new AAB | Rollback = `eas update:republish` of the previous group, or halt the rollout in Play |

**Sources** (searched 2026-12-05):

- [Target API level requirements — Play Console Help](https://support.google.com/googleplay/android-developer/answer/11926878)
- [Changes to Google Play's billing requirements for developers serving users in India](https://support.google.com/googleplay/android-developer/answer/13306652)
- [Understanding user choice billing on Google Play](https://support.google.com/googleplay/android-developer/answer/13821247)
- [Understanding Google Play's AI-Generated Content policy](https://support.google.com/googleplay/android-developer/answer/14094294)
- [Android Developers Blog, Aug 2026 — GenAI safety and non-consensual intimate content](https://android-developers.googleblog.com/2026/08/ensuring-safety-genai-preventing-non-consensual-intimate-content.html)
- [Details on Google Play's Photo and Video Permissions policy](https://support.google.com/googleplay/android-developer/answer/14115180)

Claims marked [A] above weren't confirmed in an official source this session.

## 7. Analytics, KPIs and funnels

**Server-authoritative (exists):**

- `CreditTransaction`, `MinuteTransaction` (spend, refund, grant)
- `Generation`, `Project` / `Clip` status (processing outcomes)
- `LoginEvent`, `UserEvent` (activity)
- `Purchase` / `Invoice` (revenue)

**App counts (exists):** `AppEventDaily` via `POST /events`. These are counts only, with no user identity.

**Add (P1):** a `client` dimension on server events (API doc §5.7), plus these app event names:

| Event | Fired when |
|---|---|
| `app_open` | App comes to the foreground |
| `signup_started` / `signup_completed` | — |
| `autoclip_source_picked` | Properties: `upload` / `assets` / `link` / `share` |
| `autoclip_generate_tapped` | — |
| `clip_saved` / `clip_shared` / `clip_posted` | — |
| `tool_run` | Property: tool ID |
| `report_sent` | — |
| `push_opened` | Property: type |

Device model, OS and app version come from Sentry and Play vitals, not from our own collection.

**Install attribution:** use the Play Install Referrer only if a campaign needs it (P2). Meta's Conversions API already exists on the web.

**KPIs and funnels:**

```mermaid
flowchart LR
  I[Install] --> S[Sign-up complete] --> A[First AutoClip started] --> D[First clip ready] --> X[First save/share/post] --> R[Return D7] --> P[Paid plan on web]
```

| KPI | Definition | Target (proposed) |
|---|---|---|
| Activation | Sign-ups with a first clip saved, shared or posted ≤ 24 h | ≥ 35% |
| Time to first export | Median from install to first saved clip | ≤ 15 min |
| Processing success | Done ÷ (done + failed) for app-started runs | ≥ 97% |
| Retention | D1 / D7 / D30 | 40% / 25% / 12% |
| Paid conversion | Android-originated users with a paid plan by D30 | Baseline month 1 |
| Report rate | Reports ÷ AI outputs | Monitor; investigate above 0.5% |
