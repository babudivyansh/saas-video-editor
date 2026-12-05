# Clipiro Android — Implementation Backlog

Date: 2026-12-05. **Nothing here is approved for building yet.** Each task lists:

- its ID and priority;
- the requirement IDs it covers (from `ANDROID_PRD.md`);
- the files it is likely to touch (existing paths verified on 2026-12-05);
- its acceptance criteria.

Owner "You" means a console or account action only you can take.

---

## Epic REL: Device bring-up and release setup (M0, M2)

| ID | Pri | Task | Owner | Files / place | Acceptance |
|---|---|---|---|---|---|
| REL-T1 | P0 | Create the EAS project; put `EAS_PROJECT_ID` in EAS env; first `development` and `preview` builds | You + Claude | `apps/mobile/app.config.js`, `eas.json` | Preview APK installs and opens on a phone |
| REL-T2 | P0 | Firebase project → `google-services.json` (EAS file env `GOOGLE_SERVICES_JSON`); FCM V1 service-account key uploaded to EAS | You | Firebase console, EAS | A test push (`autoclip_render_complete`) arrives and deep-links |
| REL-T3 | P0 | Sentry project; `EXPO_PUBLIC_SENTRY_DSN`, `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` in EAS | You | Sentry, EAS | A forced test crash appears with source maps and no PII |
| REL-T4 | P0 | Android OAuth clients in the web client's Google Cloud project: debug SHA-1, EAS upload-key SHA-1, **Play app-signing SHA-1** | You | Google Cloud console | Google sign-in works on preview and on the Play internal build |
| REL-T5 | P0 | First `production` AAB → Play internal track; enrol in Play App Signing | You + Claude | `eas build -p android --profile production`, `eas submit` | The build is on the internal track |
| REL-T6 | P0 | Store listing: icon, feature graphic, 6–8 screenshots (from the device run), short and full description, category | You + Claude | Play Console; screenshots from `design/png` style | The listing passes the console checks |
| REL-T7 | P0 | Data safety, content rating, AI declarations, ads (none), target audience (18+ or 13+; decide) | You | Play Console; draft in `docs/mobile/RELEASE.md` | All declarations green |
| REL-T8 | P0 | Reviewer test account with balance and Pro, plus notes for reviewers | You | Play Console App access | Reviewer can reach every premium feature |
| REL-T9 | P0 | Staged rollout plan and halt criteria | You | Play Console | 10% → 100% with vitals gates |
| REL-T10 | P1 | YouTube Data API quota increase form | You | Google Cloud | Quota raised |
| REL-T11 | P1 | OAuth verification of `youtube.upload` | You | Google Cloud | No "unverified app" screen |

## Epic QA: Device QA (M0)

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| QA-T1 | P0 | Install the Maestro CLI. Run `.maestro/signup-autoclip-download.yaml` and `edit-export.yaml` with `RUN_AUTOCLIP` / `RUN_EXPORT` on a funded test account | Both pass on emulator + 1 phone |
| QA-T2 | P0 | Manual pass of every screen on the 3-device matrix: TalkBack, 1.3× font, edge-to-edge, offline | Results recorded in `QA.md` §6; critical and major bugs fixed |
| QA-T3 | P0 | Performance baseline (cold start, scroll, memory) | Numbers recorded against the targets |
| QA-T4 | P0 | Face-safe reframing test set (20 videos) and metric script | Baseline ≥95% or backend issues filed |
| QA-T5 | P1 | Security pass (IDOR, idempotency replay, MobSF) | No high findings |

## Epic AUTO: AutoClip

### AUTO-T1 (P0): AutoClip parity with the web

**Covers** AUTO-008…011.

**Story.** As a creator, I want the same AutoClip options on my phone as on the web, so that clips look the same wherever I start them.

**Tasks:**

1. `packages/shared/src/schemas/create.ts`:
   - `aspectRatioSchema` adds `4:5`;
   - add `zoomStyle`, `aiVideoBroll`, `animatedCaptions` and `facecamBox` to `autoClipSettingsSchema`;
   - update `create.test.ts:36`.
2. `app/api/mobile/v1/jobs/route.ts` `startAutoClip`: pass the fields to the web route.
3. `apps/mobile/src/features/create/AutoClipSheets.tsx`: ratio pill, zoom style pills, AI B-roll toggle with its price, animated captions toggle with its plan gate.
4. Contract test: the mobile request equals the web's body for the same settings.

**Acceptance:** the AUTO-008…011 tests in the testing doc.

### AUTO-T2 (P0): Facecam box picker

**Covers** AUTO-010.

New `FacecamPicker` screen: video frame + draggable/resizable box → fractions; shown only for `gaming` / `gaming_pip`.

**Acceptance:**

- The box is stored and sent.
- The render matches the web for the same box.
- The picker is accessible: nudge buttons for TalkBack users.

### AUTO-T3 (P1): Share-to-Clipiro

**Covers** AUTO-005.

`app.json` gets intent filters for `ACTION_SEND` with `video/*` and `text/plain`, through an Expo config plugin or a share-intent library (pick one that supports SDK 57). Route the result to `/create/autoclip`. Handle signed-out, cold start and warm start.

**Acceptance:** UI/UX plan §4.6.

### AUTO-T4 (P0, decision D3): YouTube links in the Play build

Server-side switch in `/tools` or `/me` (e.g. `linkHosts`) that drops the YouTube hosts for `client=android`. The app reads it instead of the static `SOURCE_HOSTS`.

**Acceptance:**

- A pasted YouTube link shows "YouTube links aren't supported in the app yet. Upload the file instead."
- The web is unchanged.

### AUTO-T5 (P2): Per-clip layout switch and re-render

**Covers** AUTO-018 / 024.

Reuse the web's clip edit panel APIs and `auto-clip-rerender` (1 credit).

## Epic EDIT: Editor

| ID | Pri | Task | Files | Acceptance |
|---|---|---|---|---|
| EDIT-T1 | P0 | Round-trip safety: the phone keeps fields it doesn't understand (a passthrough schema or a merge-on-save) | `packages/shared/src/editor/*`, `apps/mobile/src/features/editor/docOps.ts`, `store.ts` | EDIT-001/008 tests pass on 3 real web projects |
| EDIT-T2 | P1 | Wire clip tools Dub, Remove subtitles, Voice changer to `app/api/editor/ai/*` through the new `editor-ai` job type | `features/editor/panels.tsx:658-712`, `app/api/mobile/v1/jobs/route.ts` | The "Soon" buttons are gone; each runs, charges and refunds like the web |
| EDIT-T3 | P2 | 4K export option for Pro+ (≤5 min) | `ExportScreen.tsx`, `projects/[id]/export/asset` | Pro sees 4K; Starter sees a plan gate with no buy button |

## Epic TOOL: AI tools

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| TOOL-T1 | P1 | Clip dubbing sheet on the clip sheet (29 languages, Pro, 20 credits/min) via `clip-dub` job | Dubbed clip appears under the clip; refund on failure |
| TOOL-T2 | P1 | AI Photo Editor screen (toolKit pattern), `photo-edit` job | Result in AI assets; Report available |
| TOOL-T3 | P1 | Brainstormer screen, `brainstorm` (synchronous, fair-use cap) | Ideas render; copying to the Composer works |
| TOOL-T4 | P1 | Auto Edit flow (multi-select Assets → template → job) | Matches the web output for the same inputs |
| TOOL-T5 | P2 | Voice cloning switch-on (after D7) | `VOICE_CLONING_ENABLED=true`; clone + voiceover works |
| TOOL-T6 | P2 | Free utilities (compressor, MP3, balancer) as server jobs | Each works on a 200 MB file; free |

## Epic SEC: Safety and policy

### SEC-T3 (P0): Report AI output

**Covers** TOOL-002.

1. `POST /api/mobile/v1/reports` (zod schema in `packages/shared`) → `lib/admin/content-review.ts` queue; 20/day per user.
2. `ReportSheet` component.
3. Entry points: AI assets, tool results, the clip sheet, Assistant replies (long-press).

**Acceptance:** UI/UX plan §4.5.

### Other policy tasks

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| POL-T1 | P0 | D4: drop `READ_MEDIA_VIDEO`; save without the album (MediaStore insert needs no permission on Android 10+; Android 7–9 keep `WRITE_EXTERNAL_STORAGE` with `maxSdkVersion=28`) | The merged manifest has no `READ_MEDIA_VIDEO`; save works on Android 10–16 |
| POL-T2 | P0 | Check that moderation runs on app uploads (shared upload path) | A test upload is moderated (staging or a prod test account) |
| SEC-T4 | P1 | Rate-limit and alert on report floods | — |

## Epic NOTIF: Notifications

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| NOTIF-T1 | P0 | Verify the notification permission is asked at the first Generate (not at launch) on Android 13+ | Prompt timing is correct |
| NOTIF-T2 | P1 | New types `credits_low`, `minutes_low`, `subscription_renewing`, `subscription_expired`, `upload_complete` in `lib/notify.ts` `PUSH_TYPES`, each with an `appHref` and a phone toggle | Each fires once per trigger and deep-links |

## Epic PROJ: Projects

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| PROJ-T1 | P1 | Rename a project (PATCH `projects/[id]` `title`) | Rename shows on the web |
| PROJ-T2 | P1 | Send `durationSec` from Assets uploads | Assets-uploaded videos show in AutoClip's Assets picker |

## Epic JOB: Job lifecycle

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| JOB-T1 | P1 | `POST /jobs/:id/cancel`, and `cancelled` / `expired` statuses; older apps fall back to `failed` | Cancelling a queued job refunds; the app shows Cancelled |

## Epic ANL: Analytics

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| ANL-T1 | P1 | `client` dimension on `UserEvent`, `LoginEvent`, `Project`, `Generation` (needs a migration, which needs your OK) | Admin dashboard can split web vs Android |
| ANL-T2 | P1 | App event names (testing doc §7) | Counts appear in `AppEventDaily` |
| ANL-T3 | P2 | Play in-app review prompt after the 3rd saved clip | Prompt shown at most once per 90 days |

## Epic BILL: Billing (only if D1 = B/C)

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| BILL-T1 | P2 | Play Console products (subscriptions + consumable packs) mirroring the `Plan` rows | Products active |
| BILL-T2 | P2 | `react-native-iap` or expo-iap integration | Purchase flow with license testers |
| BILL-T3 | P2 | `POST /billing/play/verify` + RTDN webhook + `Purchase.provider` (migration) | Payment tests in the testing doc §3 pass |
| BILL-T4 | P2 | India alternative billing (Razorpay) next to Play Billing | Choice screen; fee reporting to Google |
| BILL-T5 | P2 | Cross-store guard (no double subscriptions) | Second checkout blocked with a clear message |

## Epic COPY / DEP: Housekeeping

| ID | Pri | Task | Acceptance |
|---|---|---|---|
| COPY-T1 | P0 | Remove or derive the static `PLANS` numbers in `packages/shared/src/schemas/account.ts` from `/plans` wherever they're shown | No stale numbers on any screen |
| DEP-T1 | P0 | Triage `npm audit` (69) in `apps/mobile`; patch runtime deps only, never `--force` | No high/critical runtime findings |
| DEP-T2 | P1 | Keep Expo patch bumps current (the CI `expo-doctor` check) | CI green |
