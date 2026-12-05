# Clipiro Android — Codebase Audit

Audit date: **2026-12-05**. Branch audited: `origin/main` at `0ddbefc3`.

This audit covers the Android work that already exists. **This is not a new project.** An Expo / React Native app was built in 16 phases between 2026-10-01 and 2026-10-12. Every one of those PRs (#286–#335) is merged to `main`.

## How to read this document

| Label | Meaning |
|---|---|
| **Verified (this audit)** | I ran a check on 2026-12-05 and saw it pass: a command, a test run, or a request to production. |
| **Evidence in code** | The code and tests exist, but nothing was run on a phone or emulator in this audit. |
| **Unable to verify** | It needs a device, a Google or Firebase console, or a production database I didn't use. |

Nothing here is called "working on a phone". **No Android build of this app has ever been run end to end**, so no feature has that status yet (see §4).

---

## 1. Where the Android work lives

| Path | What it is |
|---|---|
| `apps/mobile/` | The Expo app. It has its own `package.json` and lockfile and is deliberately **not** an npm workspace member, so Hostinger never installs Expo. |
| `apps/mobile/src/app/` | Expo Router routes: 60 route files. |
| `apps/mobile/src/features/<area>/` | Screens and logic for assets, auth, create, editor, home, insights, onboarding, projects, social and you. |
| `apps/mobile/src/components/` | 24+ design-system components (Button, Card, Sheet, Toast, Slider, FilterPills, StatusBadge and others). |
| `apps/mobile/src/theme/` | Dark emerald tokens. They are checked against `app/globals.css` by `lib/mobile-tokens.test.ts`. |
| `apps/mobile/src/lib/` | API client (`ApiClient`, NDJSON streaming), query client, Sentry, polling, file probing, phone preferences. |
| `apps/mobile/mocks/` | Fixtures. **Tests use them only**: `src/test/mockServer.ts` serves them as the API. The app itself doesn't read them. |
| `apps/mobile/.maestro/` | 2 end-to-end flows (`signup-autoclip-download.yaml`, `edit-export.yaml`). **Never run.** |
| `apps/mobile/android/` | A local `expo prebuild` output from **2026-10-08**. It is **gitignored and stale**: its manifest still lists `SYSTEM_ALERT_WINDOW` and `allowBackup="true"`, both of which `app.json` now removes. EAS builds regenerate it (Continuous Native Generation), so ignore this folder. |
| `packages/shared/` (`@clipiro/shared`) | Zod schemas, catalogues and the editor `TimelineDoc`, shared by the web app and the phone. |
| `app/api/mobile/v1/**` | 87 mobile API route files. Most **wrap the web route handlers** through `lib/mobile/http.ts` (`callWeb`, `asMobileSession`) instead of copying logic. |
| `lib/mobile/*.ts` | Mobile response builders (account, assets, billing, editor, jobs, notifications, posts, projects, social, voices, brand kit, app events), each with vitest tests. |
| `docs/mobile/` | `ARCHITECTURE.md`, `BILLING.md`, `SCHEDULING.md`, `QA.md`, `RELEASE.md`, `ROUTES.md`, `CLAUDE.md`. |
| `PLAYBOOK.md`, `design/` | The original 16-phase playbook and the 50-screen design handoff (HTML in `design/screens/` is the source of truth). |

## 2. Technology stack (from the code)

| Layer | What's used | Evidence |
|---|---|---|
| Framework | **Expo SDK 57** (`expo ~57.0.34`), **React Native 0.86.3**, React 19.2.4 (pinned through `overrides`) | `apps/mobile/package.json` |
| Language | TypeScript 6 (strict) | `tsconfig.json` |
| Navigation | Expo Router 57 (file routes, typed routes). Tabs come from `expo-router/js-tabs`, and signed-in vs signed-out screens are separated with `Stack.Protected`. | `src/app/_layout.tsx`, `src/app/(tabs)/_layout.tsx` |
| Server state | TanStack Query 5. No retries on 4xx; refetches when the app returns to the foreground. | `src/lib/queryClient.ts` |
| Local state | zustand 5 (session, AutoClip draft, upload queues, editor store) | `src/state/`, `src/features/*/store.ts` |
| Lists | FlashList 2.0.2 | projects and assets screens |
| Media | `expo-video` (playback and probing), `expo-audio` (playback only, microphone off), `expo-image` | features/editor, features/assets |
| Files | `expo-document-picker`, `expo-image-picker` (camera off), `expo-file-system`, `expo-media-library` (video-only granular permission), `expo-sharing`, `expo-clipboard` | `app.json` plugins |
| Auth storage | `expo-secure-store` (Android Keystore-backed) | features/auth |
| Google sign-in | `react-native-nitro-google-signin` | features/auth |
| Push | `expo-notifications` through the Expo push service, which uses FCM | `lib/push.ts` (server) |
| Crash reporting | `@sentry/react-native`. It stays off when there's no DSN and sends no personal data. | `src/lib/sentry.ts`, `app.config.js` |
| Over-the-air updates | `expo-updates` with a `fingerprint` runtime version | `app.json` |
| Builds | EAS: `development` (APK, dev client), `preview` (APK, prod API), `production` (**AAB**, remote `autoIncrement`, submits to the internal track as a draft) | `eas.json` |
| SDK levels | **compileSdk 36, targetSdk 36, minSdk 24** (React Native 0.86 defaults) | `node_modules/react-native/gradle/libs.versions.toml` |
| Package name | **`com.clipiro.app`**; deep-link scheme `clipiro://` | `app.json` |

## 3. Checks run in this audit (2026-12-05)

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` (apps/mobile) | **0 errors**: Verified |
| Lint | `npx expo lint` | **Clean**: Verified |
| Unit and screen tests | `npx jest --ci` | **21 suites, 274 tests, all passed**: Verified |
| Android JS bundle | `npx expo export --platform android` | **Exported**: Verified |
| Production mobile API | `POST https://clipiro.com/api/mobile/v1/auth/refresh` with an empty body | **400** (the route is deployed and validates input): Verified |
| Production auth gate | `GET /api/mobile/v1/me`, `/tools`, `/plans` with no token | **401**: Verified |
| Public deletion page | `GET https://clipiro.com/delete-account` | **200**: Verified (Play blocker B2 is fixed) |
| Privacy policy | `GET https://clipiro.com/privacy` | Has an "Android App" section and names `youtube.upload`: Verified (Play blocker B1 is fixed) |
| Native build (Gradle / EAS) | — | **Not run.** There are no APK or AAB outputs anywhere in the repo. The Gradle build from this tooling's sandbox was blocked in October, and you skipped the device run on 2026-10-12 (`docs/mobile/QA.md` §6). |
| `expo-doctor` | — | Not run here (it needs the network). CI runs it on every mobile PR. |
| Web vitest for `lib/mobile/*` and `app/api/mobile/**` | — | Not run here. CI runs them on every PR, and the PRs merged green. |

## 4. Feature audit

Status values follow the requested scale. Because no device run has happened, the best status any feature can honestly have today is **"Implemented but requires testing"**.

| Feature | Current status | Evidence / file path | Issues | Required action | Priority |
|---|---|---|---|---|---|
| Splash, onboarding (Welcome / Create / Generate / Grow) | Implemented but requires testing | `src/app/onboarding/*`, `app.json` splash plugin | — | Device check | P0 |
| Email sign-up + OTP | Implemented but requires testing | `src/app/(auth)/sign-up.tsx`, `otp.tsx`; `app/api/mobile/v1/auth/signup(/verify,/resend)` | — | Device check against prod | P0 |
| Email login (+ unverified-email path) | Implemented but requires testing | `(auth)/login.tsx`; `auth/login`, `auth/login/verify-email`, `auth/login/resend` | — | Device check | P0 |
| Two-factor (TOTP) login | Implemented but requires testing | `(auth)/two-factor.tsx`; `auth/2fa` | — | Device check | P1 |
| Forgot password | Implemented but requires testing | `(auth)/forgot-password.tsx`; `auth/forgot-password` | The reset itself finishes on the web (`/reset-password`). There's no in-app reset screen. | Decide whether an App Link should open the app (P2) | P1 |
| Google sign-in | Implemented, **blocked by setup** | features/auth; `auth/google` | Needs an Android OAuth client (package + SHA-1 of the EAS upload key **and** the Play app-signing key) | Create the OAuth clients; device check | P0 |
| Session persistence + token refresh | Implemented but requires testing | `expo-secure-store`; `auth/refresh` (1-hour access token, rotating 60-day refresh) | — | Device check: kill and relaunch, wait for expiry | P0 |
| Logout (deletes this device's push token) | Implemented but requires testing | `auth/logout` | — | — | P0 |
| Account deletion | Implemented but requires testing | You → Settings → Delete; `me/deactivate`; public `/delete-account` (200) | Accounts with purchases are anonymised, not hard-deleted (by design, PR #336) | — | P0 |
| Home dashboard (balances, Continue, jobs, tools) | Implemented but requires testing | `features/home/HomeScreen.tsx`; `home` | Parity with the web dashboard was checked in Oct (p8-home-parity) | Re-check after the Starter/Agency renames | P0 |
| Tools list | Implemented but requires testing | `features/home/ToolsScreen.tsx`; `tools` (live `ToolConfig`, hides downloaders) | 4 tools show "Coming soon": Brainstormer, Video Compressor, Audio Balancer, MP3 Converter | See the parity matrix | P1 |
| **AutoClip: upload from phone** | Implemented but requires testing | `features/create/upload*.ts`, `uploads`, `uploads/part-urls`, `uploads/complete`, `uploads/abort` | Multipart S3 upload. It resumes when the app returns; there's **no foreground service**, so a long upload pauses when the app is backgrounded for a while. | Device test with a 1–2 GB file | P0 |
| AutoClip: pick from Assets | Implemented but requires testing | AutoClipScreen source picker | — | — | P0 |
| AutoClip: paste a link | Implemented but requires testing | `packages/shared/src/sources.ts` (YouTube, Twitch, Vimeo, Loom, Drive, Dropbox) | **Play policy risk** for YouTube links (see the PRD, risk R3) | Product decision D3 | P0 (decision) |
| AutoClip: settings (length, count, ratio, captions, reframe, zoom, speaker mode, silences, fillers, instructions) | Implemented but requires testing | `features/create/AutoClipSheets.tsx`, `packages/shared/src/schemas/create.ts` | **Behind the web.** Missing: 4:5 ratio (the web has `AUTOCLIP_ASPECTS` with 4:5), `aiVideoBroll`, `zoomStyle`, `facecamBox`, `animatedCaptions`. The shared schema **rejects** `4:5` (`create.test.ts:36`). | Add the fields (task AUTO-T1) | P0 |
| AutoClip: Clip Minutes estimate + shortfall sheet (pay in credits) | Implemented but requires testing | `autoClipMinutes`, `overflowCreditsFor` in shared; the 402 shortfall sheet | — | — | P0 |
| AutoClip: progress screen | Implemented but requires testing | `src/app/(tabs)/create/run/[jobId].tsx`; `jobs/[id]` | — | — | P0 |
| AutoClip: push when done or failed | Implemented, **blocked by setup** | `lib/push.ts`, `lib/notify.ts` `PUSH_TYPES` | Needs `google-services.json`, an FCM V1 key on EAS, and an EAS project ID. **None of these exist** (`app.json` has no `extra.eas`, and there's no `google-services.json`). | Set them up (task REL-T2) | P0 |
| Project detail, clip preview, star, save to gallery, share | Implemented but requires testing | `(tabs)/projects/[projectId].tsx`; `clips/[id]`, `clips/[id]/download` | Gallery save needs `READ_MEDIA_VIDEO` (policy risk R4) | Decision D4 | P0 |
| Retry a failed clip | Implemented but requires testing | `clips/[id]/retry` | — | — | P1 |
| Projects list (search, sort, drafts, bulk delete) | Implemented but requires testing | `features/projects/*`; `projects`, `projects/delete`, `clips/delete` | No rename or duplicate | Add rename (P1) | P0 |
| Assets library (folders, storage, audio, AI assets, upload queue, archive / delete) | Implemented but requires testing | `features/assets/*`; `assets/**` | The Assets upload doesn't send a duration (noted in Oct) | Small fix | P1 |
| Mobile editor (timeline, trim, split, text, captions, audio, effects, media, voiceover, undo / redo, autosave) | Implemented but requires testing | `features/editor/*` (~2,700 lines), `projects/[id]/editor` (versioned save) | The preview is approximate. Export uses fixed output settings. The web editor grew a lot after Oct (keyframes, overlays, colour, scopes, AI video tools), so **there's a risk the phone drops fields from documents the web created.** | Round-trip test (EDIT-T1) | P1 |
| Editor AI tools (10 text operations, translate captions) | Implemented but requires testing | `editor/ai-text`, `editor/captions` | "Dub", "Remove subtitles" and "Voice changer" clip tools are hard-coded "Soon" (`panels.tsx:658-712`). The web now has `app/api/editor/ai/{dub,remove-subtitles,…}`. | Wire them (P1) | P1 |
| Editor export | Implemented but requires testing | `features/editor/ExportScreen.tsx`; `projects/[id]/export/asset` | Fixed 1080p30 (Free: 720p + watermark). The web now has 4K for Pro+ (PR #413). | Expose 4K (P2) | P1 |
| AI Image Generator | Implemented but requires testing | `create/ai-media.tsx` (image tab), `tools/enhance-prompt`, `jobs` | — | — | P1 |
| AI Voiceover (222-voice catalogue) | Implemented but requires testing | AI Media voiceover tab, `voices` | — | — | P1 |
| Speech Enhancer, Vocal Remover | Implemented but requires testing | AI Media tabs | — | — | P1 |
| Voice Changer, Background Remover, Face Swap (with consent), Subtitle Remover | Implemented but requires testing | `create/tool/[tool].tsx`, `features/create/ToolScreen.tsx` (face-swap consent at line 67) | **No in-app "report this output" control**, which Play's AI-generated content policy requires | Add reporting (SEC-T3) | P0 |
| Voice cloning | Implemented, switched off | `you/my-voices.tsx`; `voices/cloned` behind `VOICE_CLONING_ENABLED` | ElevenLabs moved to Starter on 2026-10-31. Check whether that plan allows cloning before switching it on. | Decision D7 | P2 |
| AI Assistant (Gemini, 5 tools, streamed) | Implemented but requires testing | `src/app/assistant.tsx`; `assistant/messages` | Counts as a "text-to-text AI chatbot" under Play's policy, so it needs reporting | SEC-T3 | P1 |
| Social: connect accounts (YouTube / IG / FB) | Implemented but requires testing | `social/connect/[provider]`, `social/connect/complete` | — | — | P1 |
| Social: Composer, Scheduled, Calendar, auto-post to YouTube | Implemented but requires testing | `src/app/composer.tsx`, `social/posts/**` | YouTube quota is 100 uploads a day (server cap 90 since 2026-12-06); OAuth verification of `youtube.upload` is pending | Google console tasks | P1 |
| Insights and account analytics, reports, share links | Implemented but requires testing | `(tabs)/social/insights/**`, `social/*` | — | — | P2 |
| Notifications inbox + push preferences | Implemented but requires testing | `you/notifications.tsx`; `notifications/**`, `devices` | No push types for low balance, renewal or expiry yet (only 10 types in `PUSH_TYPES`) | Add (NOTIF-T2) | P1 |
| Profile, settings, brand kit, help / contact, legal | Implemented but requires testing | `(tabs)/you/*`; `me/*`, `support/contact` | Brand kit: 2 rows say "Coming soon" | — | P1 |
| Credits and Clip Minutes history | Implemented but requires testing | `you/credits.tsx`; `me/activity` | — | — | P0 |
| Subscription (read-only; cancel / resume; invoices + PDF) | Implemented but requires testing | `you/subscription.tsx`; `billing/*` | **No way to buy in the app** (BILLING.md B1, read-only at launch) | Decision D1 | P0 (decision) |
| In-app purchases (Play Billing) | Not implemented | — | — | P2 per BILLING.md, unless D1 changes | P2 |
| Receive shared videos and links from other apps (Android share sheet) | Not implemented | Manifest has no `SEND` intent filter | — | AUTO-T3 | P1 |
| Auto Edit (raw footage → edited video) | Backend available, Android integration missing | `app/api/auto-edit/**`, `app/dashboard/auto-edit` | Built on the web after the app phases | P1 | P1 |
| AI Photo Editor | Backend available, Android integration missing | `app/api/tools/photo-edit` | — | P1 | P1 |
| Clip dubbing (ClipDub) | Backend available, Android integration missing | `ClipDub` model, web dub routes | — | P1 | P1 |
| AI Brainstormer | Backend available, Android integration missing | `app/api/tools/brainstormer` | Shown as "Coming soon" | P1 | P1 |
| Caption Studio (custom templates) | Backend available, Android integration missing | `UserCaptionTemplate`, `app/api/caption-templates` | The app picks from the catalogue but can't make templates | P2 | P2 |
| Video Compressor, MP3 Converter, Audio Balancer | Backend available, Android integration missing | `app/api/tools/{video-compressor,mp3-converter,audio-balancer}` | "Coming soon" | P2 (see the parity matrix for on-device vs server) | P2 |
| YouTube / Instagram downloaders | Deliberately excluded | `lib/mobile/account.ts:268` `NOT_IN_APP` | Play policy | Keep excluded | — |
| Light theme | Not implemented by design | `app.json` `userInterfaceStyle: "dark"`; `AGENTS.md`: "Dark-first; there is no light mode" | The PRD prompt asks for light / dark | Decision D6 | P3 |
| Analytics (first-party counts) | Implemented but requires testing | `events`, `AppEventDaily` | Counts only, no identity (by design) | — | P1 |
| Crash reporting | Implemented, **blocked by setup** | `@sentry/react-native` | Needs `EXPO_PUBLIC_SENTRY_DSN` (+ org / project for source maps) | REL-T3 | P0 |
| Device QA (Maestro, TalkBack, large fonts, performance) | Not done | `docs/mobile/QA.md` §6 | Skipped 2026-10-12 | M0 | P0 |

## 5. Technical debt and risks found

1. **Never built natively.** Every claim above rests on Jest tests that run against a mocked API, plus server unit tests. The first EAS build will probably surface native-only bugs (Nitro Google sign-in, expo-video codecs, media-library albums, notification channels).
2. **The app has fallen behind the web.** About 7 weeks of web work since 2026-10-12 hasn't reached the app: AutoClip options (4:5, AI B-roll, zoom style, facecam box, animated captions), Auto Edit, Photo Editor, clip dubbing, editor AI video tools, 4K export, Caption Studio templates, the Starter/Agency renames, and pricing changes (the voiceover rate was synced in `767e950f`).
3. **Static plan copy in the shared package.** `packages/shared/src/schemas/account.ts` `PLANS` hard-codes minutes, credits and prices. `/plans` serves live database values, but any screen reading the static constant can show stale numbers. This matters less while billing is read-only.
4. **Editor document round-trip.** The web's `TimelineDoc` gained overlays, keyframes, colour grading and tracking after the phone editor was written. The type is shared, so it compiles, but nobody has tested whether a phone save keeps everything the web added.
5. **Stale local `android/` folder.** Harmless because it's gitignored, but don't use it for any build.
6. **`npm audit` reports 69 findings in `apps/mobile`**, mostly in build-time tooling (RELEASE.md §8). They haven't been triaged.
7. **Uploads have no foreground service.** Large uploads stop when Android kills or freezes the app; they resume on return. That's acceptable, but it needs a clear message in the app.
8. **No in-app reporting of AI output.** This is a Play policy gap covering image generation, face swap, voice tools and the Assistant.

## 6. What to reuse (all of it)

Don't rewrite anything. The stack is current (SDK 57, RN 0.86, targetSdk 36), the code is typed, lint is clean, tests pass, and the server layer reuses the web's own handlers. The remaining work is **device bring-up, catching up with the web, Play compliance, and then new features**. Details are in `ANDROID_DEVELOPMENT_ROADMAP.md`.
