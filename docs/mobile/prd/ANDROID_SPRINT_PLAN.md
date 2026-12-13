# Clipiro Android — Sprint Plan (full app development)

Date: 2026-12-05. **Draft. It needs your approval along with the PRD.**

This plan turns [ANDROID_DEVELOPMENT_ROADMAP.md](ANDROID_DEVELOPMENT_ROADMAP.md) (M0–M5) into dated sprints. Task IDs refer to [ANDROID_IMPLEMENTATION_TASKS.md](ANDROID_IMPLEMENTATION_TASKS.md).

## Assumptions

- **Team:** one developer (you + Claude Code). Capacity is about 8 working days per 2-week sprint after reviews, fixes and deploys.
- **Sprint length:** 2 weeks, Monday to Friday of the following week, plus a 1-week Sprint 0 for setup.
- **Decisions:** the PRD's recommended defaults: D1 read-only, D2 keep tabs, D3 hide YouTube links, D4 drop `READ_MEDIA_VIDEO`, D5 P1 order as listed, D6 dark only, D7 check ElevenLabs first, D8 server utilities. A different answer moves work between sprints.
- **Calendar:** Christmas and New Year fall in Sprints 1–2, so their scope is lighter.
- **Google review time** is outside our control. It runs in parallel and is drawn as a waiting period.
- **Workflow (unchanged):** for every task, plan → your approval → build on its own branch → run all CI steps locally → PR → stop.
- **Approvals:** database migrations and production deploys still need your OK each time.
- **Design is done up front.** All 27 new screens and the Play Store graphics were designed on 2026-12-05 (`design/screens/` #51–77, `design/store/`). Every build task names its design file. Sprint 0 includes your design review. If you ask for changes later, they're made in the HTML before that sprint starts. Decision-dependent screens (`BN-PasteLink` for D3, `BN-PlansBuy` for D1) are adjusted once you decide.

## Timeline at a glance

```mermaid
gantt
  dateFormat YYYY-MM-DD
  title Clipiro Android sprints
  section Launch (P0)
  S0 Setup                       :s0, 2026-12-07, 5d
  S1 Device bring-up             :s1, 2026-12-14, 12d
  S2 Web catch-up                :s2, 2026-12-28, 12d
  S3 Compliance + release candidate :s3, 2027-01-11, 12d
  S4 Testing, review, launch     :s4, 2027-01-25, 12d
  Play production launch         :milestone, 2027-02-05, 0d
  section Early release (P1)
  S5 Share-in, dubbing, editor AI :s5, 2027-02-08, 12d
  S6 Auto Edit + pushes           :s6, 2027-02-22, 12d
  S7 Photo Editor, Brainstormer, analytics :s7, 2027-03-08, 12d
  Day-30 billing decision (D1)    :milestone, 2027-03-08, 0d
  section Advanced (P2)
  S8 Billing or reframe/4K        :s8, 2027-03-22, 12d
  S9 Billing finish or Caption Studio/utilities :s9, 2027-04-05, 12d
  S10 Hardening + remaining P2    :s10, 2027-04-19, 12d
  section You (parallel)
  YouTube quota + OAuth verification :y1, 2026-12-07, 45d
```

| Sprint | Dates | Theme | Release at the end |
|---|---|---|---|
| S0 | 7–11 Dec 2026 | Setup | — |
| S1 | 14–25 Dec | Device bring-up | Preview APK (internal) |
| S2 | 28 Dec – 8 Jan 2027 | Web catch-up | Preview APK |
| S3 | 11–22 Jan | Compliance + release candidate | AAB → Play internal track |
| S4 | 25 Jan – 5 Feb | Testing, review, launch | **Play production (staged)** |
| S5 | 8–19 Feb | Share-in, dubbing, editor AI | v1.1 |
| S6 | 22 Feb – 5 Mar | Auto Edit + pushes | v1.2 |
| S7 | 8–19 Mar | Photo Editor, Brainstormer, analytics | v1.3 |
| S8 | 22 Mar – 2 Apr | Play Billing **or** reframe/4K | v1.4 |
| S9 | 5–16 Apr | Billing finish **or** Caption Studio/utilities | v1.5 |
| S10 | 19–30 Apr | Hardening + remaining P2 | v2.0 |

**Launch target: week of 1–5 Feb 2027.** **Full plan (P0 + P1 + P2): end of April 2027.**

After launch, JS-only fixes ship any day through EAS Update. A new AAB is needed only when native code or the SDK changes.

---

## Sprint 0: Setup (7–11 Dec, 1 week)

**Goal:** everything that blocks a real build exists.

| Task | Owner | Done when |
|---|---|---|
| Review the 27 new screen designs + store graphics (`design/index.html`, `design/store/png/`) | You | ✅ **Approved 2026-12-05** |
| Record decisions D1–D8 in the PRD | You → Claude | §17 updated |
| Merge the PRD docs (`docs/android-prd`) | Claude (PR), you (merge) | On `main` |
| REL-T1 EAS project + `EAS_PROJECT_ID` | You (account) + Claude (config) | `eas build --profile development` starts |
| REL-T2 Firebase project, `google-services.json`, FCM V1 key on EAS | You | Files in EAS env |
| REL-T3 Sentry project + DSN + auth token on EAS | You | Values in EAS env |
| REL-T4 Android OAuth client (debug + EAS upload SHA-1) | You | Client ID created |
| Confirm the Play developer account is an **organisation** (no 14-day / 12-tester rule) | You | Confirmed |
| REL-T10 / T11 submit the YouTube quota increase and `youtube.upload` verification | You | Submitted (the review runs for weeks) |

**Exit:** a development build installs on your phone.

## Sprint 1: Device bring-up (14–25 Dec)

**Goal:** the existing app works end to end on real phones.

| Task | Est. | Done when |
|---|---|---|
| Preview build (prod API) on emulator + 3 phones (budget / mid / flagship) | 1 d | Installs and opens |
| Verify push, Google sign-in and Sentry on device | 1 d | Test push deep-links; Google login works; test crash appears in Sentry |
| QA-T1 install Maestro; run both flows | 1 d | Both pass |
| QA-T2 manual pass of all ~60 screens (TalkBack, 1.3× font, edge-to-edge, offline) | 2 d | Bugs logged in `QA.md` §6 |
| Fix critical and major device bugs | 3 d | All critical and major fixed; minor listed |

**Demo:** sign up → upload a video → Generate → leave the app → push → save a clip to the gallery, on a phone.

**Exit:** a 2-day dogfood with no crash.

**Risk:** native-only bugs (Nitro sign-in, codecs). A buffer is kept for them, and the lighter holiday week absorbs it.

## Sprint 2: Web catch-up (28 Dec – 8 Jan)

**Goal:** AutoClip and the editor match today's web.

| Task | Est. | Done when |
|---|---|---|
| AUTO-T1 4:5, zoom style, AI B-roll, animated captions (shared schema + mobile route + sheets + contract test) | 2.5 d | The AUTO-008…011 tests pass |
| AUTO-T2 Facecam box picker | 1.5 d | Box sent and rendered the same as on the web |
| AUTO-T4 hide YouTube links for the app (D3) | 0.5 d | Clear message in the app; web unchanged |
| EDIT-T1 editor round-trip safety | 2 d | 3 real web projects survive a phone save |
| COPY-T1 remove stale static plan numbers | 0.5 d | No hard-coded plan numbers shown |
| DEP-T1 triage `npm audit` (runtime deps) | 1 d | No high or critical runtime findings |
| DEP-T2 Expo SDK 57 → 58 upgrade | 1 d | Mobile CI green; no high runtime `npm audit` findings; new native build |

**Demo:** a 4:5 gaming clip with facecam made on the phone, identical to the web's output.

**Exit:** parity matrix P0 rows ✅.

### Sprint 2 status (built 2026-12-07, ahead of its dates)

| Task | Status | Notes |
|---|---|---|
| AUTO-T1 | ✅ Code + tests | 4:5 everywhere a ratio is picked or shown (AutoClip, Settings → Defaults, clip previews). Zoom style is **Jump cut / Smooth push**: the server has only those two, not the design's four. Animated captions are **always on**, like the web panel: no toggle. AI video B-roll is shown only on Agency (`studio`), like the web. Contract test: the app's request parses through the web's own `autoClipCreateSchema` |
| AUTO-T2 | ✅ Code + tests | `/create/facecam` (BN-FacecamPicker): drag, corner resize, corner presets, nudge buttons, Auto-detect. Shown only for the two gaming layouts at 9:16, like the web. The frame is the picked file's first frame or the Assets thumbnail (no playable link for Assets videos; none for pasted links). **Owed: same clip rendered from phone and web, compared on a device** |
| AUTO-T4 | ✅ | **D3 decided 2026-12-07: hide YouTube in the app.** `/me` now sends `linkHosts` (every source host but YouTube, from `lib/mobile/link-hosts.ts`); the link sheet checks against it and shows "YouTube links aren't supported in the app yet. Upload the file instead." The mobile jobs route refuses YouTube links too (422 `link_not_supported`), so an old app can't get round it. To bring YouTube back, return `SOURCE_HOSTS` from `mobileLinkHosts()`: no app release needed. The web is unchanged. Copy that named YouTube (link tile, placeholder, onboarding) now doesn't |
| EDIT-T1 | ✅ Tests | The web and the app already share one timeline module, and the save schema passes documents through untouched. New `roundTrip.test.ts` runs every phone edit on three web-shaped documents (Smart reframe + word captions + markers; graded multi-clip with PiP, sticker keyframes, track switches; animated grouped text) plus unknown future fields, and the server test checks the save route forwards them unchanged. One fix: a start trim now re-bases the Smart reframe camera path. **Owed: a save from the phone on 3 real web projects** |
| COPY-T1 | ✅ | Subscription → "What's included" reads the live `/plans` (minutes, credits, storage, upload length). `PLANS` stays only for plan names. `AUTOCLIP_LIMITS` (upload size/length checks before upload) is still a copy of the server's limits; the server re-checks |
| DEP-T1 | ✅ (via DEP-T2) | `npm audit fix` (patch bumps only): 1 critical + 2 high gone (cross-spawn, ws, node-forge, terser). The last **3 high** (`expo-router` 57 → `query-string` 7 → `decode-uri-component` 0.2: a crafted link could freeze the app) went with the SDK 58 upgrade: `npm audit --omit=dev` now shows **0 high, 0 critical**. Left: 23 moderate, all `minimatch` inside Expo's CLI/fingerprint build tooling, not in the app bundle |
| DEP-T2 | ✅ (code) | Expo SDK **58.1.2** (React Native 0.88.2, expo-router 58.0.35, `expo-share-intent` 9.0.0; its plugin options are unchanged). React stays **19.2.4** like the web (SDK 58 ships 19.3.0; RN 0.88's renderer reads only the internals 19.2.4 has, and has no exact-version check); `@types/react` is excluded from `expo install` checks for the same reason. Breaking changes fixed: tab bar uses `emitter`/`navigateToTab` (expo-router's own tab bar API); refs typed with `TextInputInstance`/`ScrollViewInstance` (RN strict TS API); `File.write()`/`readBytes()` are async now; `router.canGoBack()` throws during the first render, so Assets uses `useCanGoBack()`; the tabs name Home as their initial route (after sign-in the new router otherwise opened You); Gesture Handler 3.3 keeps the `Gesture` builder API we use. Tests moved to RNTL 14 (async `render`/`fireEvent`/`act`, `test-renderer` 1.2) and Jest 30, with Reanimated's Jest resolver + `setUpTests()` and a `GestureHandlerRootView` in the test wrapper; `@shopify/flash-list` 2.3 is ES-module only, so Jest transforms it. The a11y audit caught the Assistant's 36dp suggestion chips: they now have a 44dp hit area. R8 now minifies release builds by default (SDK 58 template). **Needs a new EAS native build (dev client and release); owed on a phone: cold start into each tab, share intent, push, upload resume** |

## Sprint 3: Compliance + release candidate (11–22 Jan)

**Goal:** a Play-ready build on the internal track.

| Task | Est. | Done when |
|---|---|---|
| SEC-T3 Report AI output: `POST /reports` + ReportSheet + all entry points | 2 d | Report lands in `/admin/content/review` |
| POL-T1 drop `READ_MEDIA_VIDEO` (D4); save without the album | 1 d | Merged manifest is clean; save works on Android 10–16 |
| POL-T2 check moderation on app uploads | 0.5 d | Confirmed |
| NOTIF-T1 notification permission asked at the first Generate | 0.5 d | Correct timing |
| QA-T4 reframing test set (20 videos) + metric | 1.5 d | Baseline recorded; backend issues filed |
| QA-T3 performance baseline | 0.5 d | Numbers vs targets recorded |
| REL-T5 first production AAB → internal track; Play App Signing; add the app-signing SHA-1 to the OAuth client | 1 d | Google sign-in works on the Play build |
| REL-T6 / T7 / T8 store listing, screenshots, Data safety, content rating, AI declaration, reviewer account | 1 d (+ your console time) | All console sections green |

**Exit:** a release candidate on the internal track with ≥5 testers invited.

### Sprint 3 status (code part, built 2026-12-08)

| Task | Status | Notes |
|---|---|---|
| SEC-T3 | ✅ | New `ContentReport` table (migration `20261208090000_content_reports`, RLS on, purged with the account). `POST /api/mobile/v1/reports` takes only the caller's own asset, clip or Assistant reply (404 otherwise), 20 a day, and keeps a reply's text since "New chat" deletes it. One `ReportSheet` for the whole app (reasons from the UI/UX plan §4.5, optional note, toast on send). Entry points: tool results (one tap, flag button), AI Assets images and audio rows → menu → "Report this result", Assets menu for any AI file, clip sheet → Report, long-press (or TalkBack action) on an Assistant reply. Admin: Content review gets **Reported uploads / clips / replies** tabs with reasons and notes; approve or remove closes the reports (removing a reply deletes it from the user's chat) |
| POL-T1 | ✅ (config) | The manifest removes every `READ_MEDIA_*` permission. Legacy `READ`/`WRITE_EXTERNAL_STORAGE` stay with `maxSdkVersion` 32, not 28: expo-media-library asks for them on Android 10–12 before saving. **Owed: save on an Android 10–12 phone** |
| POL-T2 | ✅ (code) | App uploads go through the web's `upload/multipart/complete` → `adoptExistingS3Object`, which queues the moderation scan. Only editor exports skip it (made from already-scanned files, same as the web). **Owed: one live upload checked in Content review** |
| NOTIF-T1 | ✅ | Launch only registers if already allowed (`ask: false`); the prompt shows when the first AutoClip run starts, and from the Run screen's button. New test pins it |
| QA-T4 | ⏸ | Needs 20 real reframing runs (credits and provider spend): your go-ahead |
| QA-T3 | ⏸ | Needs your phone |
| REL-T5–T8 | ⏸ | Need the Play Console account |

## Sprint 4: Testing, review, launch (25 Jan – 5 Feb)

**Goal:** live on Play.

| Task | Est. | Done when |
|---|---|---|
| Internal testing ≥7 days; fix tester bugs | 3 d | No open critical or major bugs |
| QA-T5 security pass (IDOR, idempotency replay, MobSF) | 1 d | No high findings |
| Submit for production review; answer reviewer questions | — | Approved |
| REL-T9 staged rollout 10% → 25% → 50% → 100% with vitals gates (crash-free ≥99.5%, ANR <0.47%) | — | 100% |
| Start P1 in the spare time: PROJ-T1 rename, PROJ-T2 Assets `durationSec` | 1.5 d | Merged |

**Exit:** **app live in production.** Announce it on the website.

### Sprint 4 status (code part, built 2026-12-08)

| Task | Status | Notes |
|---|---|---|
| QA-T5 IDOR | ✅ No findings | Every `/api/mobile/v1` route that takes an id either wraps the web route (its own owner check) or scopes its query to the caller (`userId`, or `project.userId` for clips): assets, folders, clips, projects, editor, export, jobs, invoices (+ PDF via the web), notifications, social accounts/posts/competitors/reports/share links, cloned voices, reports. Ids sent in bodies (composer clip/asset, AutoClip asset, tool inputs) are scoped too. `auth-coverage.test.ts` still proves every handler checks the caller |
| QA-T5 replay | ✅ 1 medium fixed | The client never resends a POST (only after a 401, which the server rejects before acting). But every tap made a new idempotency key, so a retry after a lost answer could charge twice, and AutoClip had no key at all. Now `src/lib/startJob.ts` keeps the key until the server answers, for every paid start (AI tools, voiceover in the editor, AutoClip from the screen and after an upload). The server remembers AutoClip keys in Redis for an hour: the same key returns the first run, or 409 `already_starting`; a refused start frees it |
| QA-T5 MobSF | ⏸ | Static scan of the APK: needs MobSF downloaded (your OK) |
| PROJ-T1 | ✅ | Rename was in the Projects list already (the web's PATCH, so the web shows it); now also a pencil on the project's own screen |
| PROJ-T2 | ✅ | Assets uploads read a video or audio file's length (hidden player) before sending, so they show in AutoClip's Assets picker. Files uploaded before this still have none |
| Internal testing, review, staged rollout | ⏸ | Need the Play Console account, testers and a build on the internal track |

## Sprint 5: Share-in, dubbing, editor AI (8–19 Feb)

| Task | Est. | Done when |
|---|---|---|
| AUTO-T3 Share-to-Clipiro (video + link, cold and warm start, signed out) | 2.5 d | Sharing from Gallery, Files and Drive opens AutoClip filled in |
| TOOL-T1 clip dubbing sheet (29 languages, Pro) | 2 d | Dubbed clip appears; refund on failure |
| EDIT-T2 editor clip tools: dub, remove subtitles, voice changer | 2 d | No "Soon" buttons left |
| JOB-T1 job cancel + `cancelled` / `expired` statuses | 1.5 d | Cancelling a queued job refunds |

**Release:** v1.1 (new AAB, because the share intent is native).

### Sprint 5 status (built 2026-12-08)

| Task | Status | Notes |
|---|---|---|
| JOB-T1 | ✅ | `POST /jobs/:id/cancel` cancels an unfinished AI tool job through the web route's own cancel (instant refund); the web's job id is kept in Redis when the job starts. AutoClip runs and exports: 409 `not_cancellable` (the web can't cancel them either). New statuses `cancelled` (stopped by the user) and `expired` (pending past the restart cutoff, or failed by the restart reconciler); sent only to apps that ask (`GET /jobs/:id?v=2`), older apps still see `failed`. App: a Cancel button on every running tool job |
| TOOL-T1 | ✅ | Clip sheet → **Dub**: the server's 29 languages, this clip's price (20 AI credits a minute), Pro gate (no buy button). Wraps the web's clip dub route (`/clips/:id/dubs`), so the charge, one-dub-per-language and refund-on-failure are the web's. Dubs show under the clip with Save and Share once ready; in-flight dubs are polled |
| EDIT-T2 | ✅ | No "Soon" left in the editor. New `editor-ai` job type runs the web editor's own routes: **Dub** (voice under the clip, the clip's sound off, one undo step) and **Remove subtitles** (the clip points at the cleaned file, same moment). **Voice changer**, **Enhance speech** and **Remove vocals** work on the selected audio clip (the AI tools, on the clip's whole file). Jobs keep going when the panel closes. Dub languages are a copy of the web's, pinned by `lib/mobile-create-schema.test.ts` |
| AUTO-T3 | ✅ (code) | `expo-share-intent` (8.0.1 on SDK 57; 9.0.0 since the SDK 58 upgrade, DEP-T2), Android only (`text/*` and `video/*`, `singleTask`). One `ShareIntentHandler` in the root layout keeps what was shared until someone is signed in, then opens AutoClip; AutoClip checks it like its own picks (file type and plan limits, or the app's link hosts: a shared YouTube link gets the D3 message). A link inside shared text is found; images and plain text get a clear message. **Needs the v1.1 native build; owed on a phone: sharing from Gallery, Files and Drive, cold and warm start, signed out** |

## Sprint 6: Auto Edit + pushes (22 Feb – 5 Mar)

| Task | Est. | Done when |
|---|---|---|
| TOOL-T4 Auto Edit flow (multi-select → template → job → result) | 5 d | Output matches the web for the same inputs |
| NOTIF-T2 low credits/minutes, renewing, expired, upload complete pushes + toggles | 2 d | Each fires once and deep-links |
| Fix bugs from launch feedback and vitals | 1 d | — |

**Release:** v1.2 (EAS Update, unless native code changed).

### Sprint 6 status (built 2026-12-08)

| Task | Status | Notes |
|---|---|---|
| TOOL-T4 | ✅ | Create → **Auto Edit**: step 1 picks one take (phone or Assets; up to 3 min, 1 on Free), step 2 the style (the web's templates or "Let the AI pick", Short 9:16 / Long 16:9, pace, layer switches, notes), then a progress screen (stage, quick draft) and the finished edit with Save, Share, Open in editor. Wraps the web's `/api/auto-edit` (same charge: Clip Minutes for the take + 5 credits, refunds, Free-plan limits); a replayed start returns the first edit (Redis, 1 h). **Follows the web's launch switch: until `AUTO_EDIT_LIVE`, only admins can start one, everyone else sees "Coming soon"** — no app release needed to open it. Differences from the design, because the server decides them: one take per edit (no joining several clips), no 30/60/90 s or ratio list |
| NOTIF-T2 | ✅ | New in-app notices + pushes, each with its own phone switch (default on, so older apps get them too): **Low balance** (rides the existing once-a-cycle low-credits / low-minutes email claims, so the thresholds match the emails: credits ≤20% of the month, minutes by `isLowMinutes`; the design's 10% would disagree with the emails), **Plan renewing or ending** (3 days before, from the subscription-reminder cron's once-per-term marker, and when it has ended), **Uploads finished** (app uploads of 100 MB or more). Each deep-links (top-up, subscription, Assets). Not built: "New features" (P2, NOTIF-005) |
| Launch-feedback bugs | ⏸ | Needs the launch |

## Sprint 7: Photo Editor, Brainstormer, analytics (8–19 Mar)

| Task | Est. | Done when |
|---|---|---|
| TOOL-T2 AI Photo Editor | 2.5 d | Result in AI assets; Report available |
| TOOL-T3 Brainstormer (copy ideas into the Composer) | 1.5 d | Works within the fair-use cap |
| ANL-T1 `client` dimension (**migration, needs your OK**) | 1.5 d | Admin can split web vs Android |
| ANL-T2 app event names; ANL-T3 Play in-app review prompt | 1 d | Counts appear; prompt shown at most once per 90 days |
| **Day-30 billing review → decide D1** | — | Decision recorded |

**Release:** v1.3.

### Sprint 7 status (built 2026-12-08)

| Task | Status | Notes |
|---|---|---|
| TOOL-T2 | ✅ | Create → **Photo editor**: describe the change (Auto model, 2 credits) or a quick preset (Remove background 1, Studio lighting / Thumbnail style 2, Upscale 2× 1 on Creator+, Expand to 9:16 2), before and after, Save / Share / Report; results in AI Assets (new asset source `photo-edit`). New `photo-edit` job type over the web's tool (its plan gates, Free daily cap, prompt policy, cancel). Prices pinned to the web's in `lib/mobile-create-schema.test.ts`. Not in the app: Erase ("Remove object"), which needs a painted mask |
| TOOL-T3 | ✅ | Create → **Brainstormer**: topic, format, audience, tone → 5 ideas (the server's number) with Copy and Use in Composer (fills the caption). Free within the web's daily fair-use cap; the cap's message shows when used up. No score or separate hook line (the server doesn't make them) |
| ANL-T1 | ✅ | Migration `20261209090000_client_dimension` (OK'd 2026-12-08): `client` (`web` default, or `android`) on `LoginEvent`, `UserEvent`, `Project`, `Generation`; a constant default, so no table rewrite. `withMobileAuth` runs app requests inside `runAsClient("android")` (lib/request-client.ts), and the create sites stamp `currentClient()`; sign-ins read the app's `Clipiro/` user agent. Admin dashboard → Acquisition gets a **Web vs Android app** card (sign-ins, projects, AI jobs, activity events over the range). Rows from before the migration count as web. **Not yet opened in a browser** |
| ANL-T2 | ✅ | New app events, counted per day: `signup_started`, `autoclip_source_upload/assets/link/share`, `autoclip_generate_tapped`, `clip_saved/shared/posted`, `report_sent`, plus `tool_run.<job type>` and `push_opened.<notification type>` (a value is part of the name, since `AppEventDaily` has no property column; no migration) |
| ANL-T3 | ✅ (code) | `expo-store-review` (OK'd 2026-12-08). After the 3rd clip saved to the gallery, ask for a Play review, then at most once every 90 days (`src/lib/storeReview.ts`; Play decides whether the sheet shows). Native: ships with the next app build |
| D1 billing review | ✅ Decided 2026-12-08 | **D1 = Path B, stay read-only** (no app purchases; plans stay on clipiro.com). Revisit with real launch data. **D7 = voice cloning stays off** |

## Sprint 8: Play Billing **or** reframe/4K (22 Mar – 2 Apr)

**Path A (D1 = build billing):**

| Task | Est. |
|---|---|
| BILL-T1 Play Console products mirroring the `Plan` rows | 0.5 d |
| BILL-T2 IAP library integration (license testers) | 2.5 d |
| BILL-T3 `POST /billing/play/verify` + RTDN webhook + `Purchase.provider` (**migration**) | 4 d |

**Path B (stay read-only):**

| Task | Est. |
|---|---|
| AUTO-T5 per-clip layout switch + re-render | 4 d |
| EDIT-T3 4K export for Pro+ | 2 d |
| TOOL-T5 voice cloning, if D7 allows | 1 d |

**Release:** v1.4.

### Sprint 8 status (Path B, built 2026-12-08)

| Task | Status | Notes |
|---|---|---|
| AUTO-T5 | ✅ | Clip sheet → **Layout**: Auto, Single, Split, Active, Facecam + game, Game + cam, Full frame. `POST /clips/:id/layout` re-renders through the web's re-render (transcript and tracking reused, no new AI work): free, up to 10 times a clip a day; a clip still rendering re-renders right after. Facecam layouts find the webcam themselves (the hand-placed box stays an AutoClip option). Layout list pinned to the server's speaker modes |
| EDIT-T3 | ✅ | Export → **1080p / 4K** on paid plans. 4K: Pro and up (the note says so below Pro, no buy button), videos up to 5 minutes, 3 credits, every side doubled (2160×3840 for 9:16). The web's 4K refusals come through as `plan_required` / `quality_too_long`. Rules pinned to the web's |
| TOOL-T5 | ⏭ | D7 = voice cloning off |

## Sprint 9: Billing finish **or** Caption Studio/utilities (5–16 Apr)

**Path A:** BILL-T4 India alternative billing (Razorpay choice screen), BILL-T5 cross-store guard, the full payment test suite, then Path B's AUTO-T5 if time is left.

**Path B:** CAP-005 Caption Studio custom templates (synced with the web `UserCaptionTemplate`), TOOL-T6 free utilities on the server (compressor, MP3, balancer).

**Release:** v1.5 (billing ships to 10% first).

### Sprint 9 status (Path B, built 2026-12-09)

| Task | Status | Notes |
|---|---|---|
| TOOL-T6 | ✅ | Create → **Video compressor / MP3 converter / Audio balancer** (D8 = on the server), on a file from the phone or Assets, with the web tools' options. New `utility` job type: the server reads the Asset from S3 and runs the web tools' own ffmpeg settings (moved to `lib/free-utilities.ts`, which the web routes now use too), saves the result to Assets and tracks it on a Generation row at 0 credits. Same daily free caps and per-tool maintenance switches as the web. Every tool in the app's catalogue now has a screen |
| CAP-005 | ✅ | You → **Caption looks**: the web's saved caption looks (Caption Studio "My templates", `UserCaptionTemplate`) through `/caption-looks`: template, font, case, size, words on screen, text and highlight colours, outline, position, motion, default; the plan's limit and template locks are the web's. Editor → Captions → **My looks** applies a look's template and accent (the editor's template captions take those; the rest is a Caption Studio setting) |

## Sprint 10: Hardening + remaining P2 (19–30 Apr)

| Task | Est. |
|---|---|
| Whatever P2 work is left from S8/S9 Path B | 3 d |
| Upload foreground service (long uploads continue while the app is in the background) | 2 d |
| AUTH-011 App Links for password reset; HOME-006 feature announcements | 1.5 d |
| Performance pass against targets; dependency and Expo SDK bump check | 1.5 d |

**Release:** v2.0. Then review P3 (light theme, tablet, iOS, automated IG/FB posting) with real usage data.


### Sprint 10 status (built 2026-12-09)

| Task | Status | Notes |
|---|---|---|
| Left-over P2 | ✅ | None left from Path B (TOOL-T5 is off under D7) |
| AUTH-011 | ✅ (code) | The reset email's `https://clipiro.com/reset-password?token=…` opens the app's **Set a new password** screen (Android App Links: `intentFilters` with `autoVerify`, exact path, so `/reset-password-request` stays on the web). `POST /api/mobile/v1/auth/reset-password` wraps the web's reset (single-use token, rate limits, every device signed out). `/.well-known/assetlinks.json` lists the app's signing fingerprints from **`ANDROID_APP_CERT_SHA256`** (empty until set, so links keep opening the website). **Owed: set the Play App Signing + upload key SHA-256 in that env var; the next native build carries the filter** |
| HOME-006 | ✅ | Home shows the newest published "featureReleases" announcement from the last 30 days, until dismissed (stored on the phone). Its button opens the app's screen (`appHref`) or the web page |
| Upload foreground service | ➡ | Built in Sprint 11 |
| Performance pass | ⏸ | Needs the phone (QA-T3) |
| SDK check | ✅ | Expo SDK 58 is stable (58.1.2); the app is on 57 and every dependency matches it. The 3 high `npm audit` findings (expo-router → decode-uri-component) are fixed by 58. The upgrade (DEP-T2) is its own piece of work: native build, `expo-share-intent` 9, re-test |

## Sprint 11: Leftovers + first P3 (added 2026-12-10)

The plan ended at Sprint 10. Chosen 2026-12-10: the remaining backlog (background uploads, SEC-T4) plus two P3 items, automatic Instagram/Facebook posting and a tablet layout. Light theme (against the dark-only rule) and iOS stay out.

### Sprint 11 status (built 2026-12-10)

| Task | Status | Notes |
|---|---|---|
| Upload foreground service | ✅ (code) | A local Expo module, `apps/mobile/modules/upload-service` (no new npm package): a `dataSync` foreground service with an "Uploading … %" notification keeps the app awake while S3 parts go up. Every upload holds it through `sendParts` (`src/lib/backgroundUpload.ts`: one service for any number of uploads, progress at most once a second, a 5 s grace between queued files). Older builds, Expo Go and tests get a no-op. **Owed: a native build (the Kotlin wasn't compiled locally: Gradle can't run here); a phone test (start a 1 GB upload, leave the app, lock the phone); the Play Console foreground-service declaration (type dataSync, with a short video)** |
| SEC-T4 | ✅ | The 20 reports/day per person stays. New: staff email (Ops → Notifications "money alerts" switch, like the AutoClip burst) when 10+ AI results are reported within an hour across everyone (once an hour), and when one person reaches their daily limit (once a day) |
| P3: Instagram/Facebook posting | ✅ (code, off) | `lib/social/meta-publish.ts`: Instagram Reels (container from a presigned link → wait for FINISHED → `media_publish`) and Facebook Page videos (`/videos` with `file_url`). Behind **`META_PUBLISH_ENABLED=true`**, which also asks for `instagram_content_publish` + `pages_manage_posts` at connect. When on, Instagram/Facebook join `AUTO_PUBLISH_PROVIDERS` everywhere (scheduler, queue, web share panel and composer, the app); accounts tell clients `autoPost`. Meta's posting limit puts the post back and pauses that account 6 h; a missing scope asks for a reconnect. Off, nothing changes. **Owed: Meta App Review for both scopes (screencast, privacy policy), then set the env var; people reconnect Meta once** |
| P3: Tablet layout | ✅ | At 600 dp and wider the app is one centred column (max 840 dp, root Stack `contentStyle`; the editor stays full width), the floating tab bar keeps a phone-like width (≤ 520 dp), and grids add columns (Assets/AI/clips 3 → up to 5, Projects 2 → 3, 16:9 clips 2 → 3). Android 16 ignores `"portrait"` on large screens, so landscape tablets get the same column. **Owed: a look on a tablet or the resizable emulator** |

## Sprint 12: PRD gaps + the phone run (2026-12-13)

### Sprint 12 status

| Task | Status | Notes |
|---|---|---|
| PROJ-002 status filters | ✅ | **Processing** and **Failed** chips on Projects (`GET /projects?status=`). Processing re-checks every 15 s |
| PROJ-004 duplicate | ✅ | Long-press an editor project → Duplicate: the timeline copied into a new draft (files are named by Asset id, so nothing in storage is copied). Not offered for AutoClip runs, which have no timeline |
| PROJ-006 collections | ✅ | Projects → star: the web's clip collections (`/api/mobile/v1/collections` wraps its routes). Create, rename, delete, take clips out; a clip's sheet → **Collect** |
| CAP-006 caption files | ✅ | Export → **Share .srt / .vtt**, made on the phone, free. `lib/editor/srt.ts` moved to `packages/shared` |
| NOTIF-005 announcement pushes | ✅ | Settings → **New features** (off by default). The feature-announcements cron pushes to phones that turned it on, beside its email |
| Share-to-Clipiro rebuilt | ✅ | `expo-share-intent` is gone. On a real phone it crashed when a shared file couldn't be looked up, never delivered a shared video (9.0.0, the latest), and copied it several times on the main thread. Our own `modules/share-intake` reads off the main thread, copies once, and answers errors with a message |
| Native build | ✅ | EAS `development` + `preview` on SDK 58. Both local Kotlin modules compile. APK: target API 36, 16 KB aligned, no `READ_MEDIA_*` |

**Found and fixed on the phone** (none visible to Jest): toasts drew behind open sheets, so "Saved" and every error went unseen; photo overlays stopped short of padded cards since RN 0.88 (`FillSvg`); filter chips scrolled away when the header grew; `callWeb` dropped the body of a DELETE; tall sheets couldn't scroll on a short phone; the clip video poked out of a scrolling sheet.

**Still not built:** AUTO-018's hand-dragged crop (the web's renderer has no manual crop either, so it's server work first) and offline editing (P3).

## Sprints 13–15: Motion (demo approved 2026-12-13; all three built; real-phone pass done 2026-12-14 on a Nothing Phone (2a) Plus; budget-phone pass still to do)

Requirements: PRD §8.12. Nothing here needs a new library or a native build: Reanimated 4 is in the app, so it can ship as an EAS Update to builds that carry Sprint 12.

| Sprint | What | Done when |
|---|---|---|
| **13: Onboarding + Home** | Motion tokens and shared helpers; the moving photo wall; splash, four onboarding pages, sign-in; Home entrances and counts; every Home section opens in detail (4 new screens); press feedback everywhere | It matches the demo on a phone; holds 60 fps on a mid-range phone; "Remove animations" respected |
| **14: Core work** | Tabs, filters, sheets, messages, loading; Projects, Clips, Assets, Collections; AutoClip upload and run; editor panels and export | Same, plus no dropped frames while scrolling 100 clips |
| **15: The rest** | Tools, Autopilot, Social, You, Assistant; a pass on a budget phone to trim what's too heavy | Every screen in `SCREENS.md` ticked |

---

## Every sprint, the same rhythm

| When | What |
|---|---|
| Day 1 | Sprint plan: confirm scope and order, and flag anything that needs a migration or deploy approval |
| Each task | Plan → approve → branch → build → local CI (typecheck, lint, cold jest, `expo export`, web vitest for touched server code) → PR |
| Mid-sprint | Device check of finished work on a real phone (not just tests) |
| Last day | Demo on device, release (EAS Update or new AAB), update `QA.md`, and carry over unfinished tasks |

## Things that can move the dates

| Risk | Effect | Mitigation |
|---|---|---|
| Many native bugs in S1 | Launch slips 1 sprint | S2 scope can shrink: COPY-T1 and DEP-T1 move to S3 |
| Play review asks questions or rejects | +1–2 weeks | Reviewer account, clear AI declarations, D3/D4 applied up front |
| YouTube verification not approved by launch | Posting shows "unverified app" | Launch anyway; auto-posting has the "your turn" fallback |
| D1 = billing | S8–S9 go to billing; reframe/4K/Caption Studio move to a later sprint (S11–S12) | — |
| Urgent web/prod work (Sentry sweeps, campaigns) | Takes sprint capacity | Keep ~20% buffer; the P1 order allows dropping the last item |
