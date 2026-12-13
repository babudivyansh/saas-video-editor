# Android app — quality pass (mobile Phase 14)

Status: **Phase 14 done in code** (2026-10-12): the audits, fixes, tests and
Maestro flows below. **The device run was skipped by decision on 2026-10-12**
(§6): TalkBack, large fonts on screen, startup and scrolling numbers, and
running the Maestro flows are still owed before release.

Decisions (Q1–Q4 all A): a device run on the dev build that you start; the
Maestro CLI installed here; everything critical or major fixed now, minor
findings listed below; two stages.

Severity: **critical** = data or money at risk, or a screen unusable for some
people; **major** = wrong or missing information, or a control some people
can't use; **minor** = rough edge.

## 1. Accessibility

| Check | How | Result |
|---|---|---|
| Every control has a role and a name TalkBack reads | `src/test/__tests__/a11y.audit.test.tsx`: opens all 51 screens of the real route tree with mock data and inspects every pressable and role-bearing element | Passes. It runs in CI, so a new unlabelled control fails the build |
| 44×44 touch targets | Same test, from each control's style plus `hitSlop` (layout isn't measured under Jest) | Passes after the fixes below |
| Colour contrast (WCAG AA 4.5:1) | `packages/shared/src/tokens.test.ts`: every text colour on every surface, and text on the filled buttons | 46/46 pass. The lowest is `fgSubtle` on `surface3`, still above 4.5 |
| Large fonts (1.3×, 2×) | Code review: text containers use `minHeight`, not fixed heights. Fixed sizes with scaling capped where space is truly fixed (tab bar labels, OTP digits, score rings, avatars) | No fixed-height text box found in the shared components. **Owed: on a device** (14.2) |
| Focus order, TalkBack walkthrough | — | **Owed: on a device** (14.2) |

Found and fixed:

| Severity | Finding | Fix |
|---|---|---|
| major | Small buttons (`Button size="sm"`, 40 high) were under 44: Home "Details", every sheet's small actions | `hitSlop` brings the touch area to 44; the look is unchanged |
| major | Stepper −/+ (AutoClip clip count, Brand Kit font size) were 36 wide | `hitSlop` to 44. The stepper itself stays one TalkBack control with increment and decrement actions |
| major | Assets and Audio sort chips (32 high), editor panels' Export (40), Competitors "Stop tracking" (36 wide) | `hitSlop` to 44 |
| — | The OTP box's tap-catcher and the stepper buttons were flagged as unnamed | Not a problem: they're deliberately hidden from TalkBack, and a labelled control speaks for them. The audit now skips such elements |

## 2. States

| Check | How | Result |
|---|---|---|
| Offline | `src/test/__tests__/states.audit.test.tsx`: every signed-in screen with every request failing to connect, retries run out | Every screen that loads data says so with a way to try again. The screens that load nothing as opened (Help, Legal, the Create hub, editor panels with no project) are listed and explained in the test |
| Empty account | Same test, every mock data area empty | No screen crashes or renders blank |
| Slow network | The retry policy below; loading skeletons on every data screen (checked by the existing screen tests) | OK |
| Expired session | The API client refreshes once on a 401 and signs out if that fails (`packages/shared/src/api/client.test.ts`); the root layout then returns to sign-in with no way back (navigation test) | OK |
| Job failure | AutoClip run failed and refunded (`create/run.test`), tool job failed and refunded (`create.test`), export failed and refunded (`editor.test`), post failed with retry (`social.test`) | OK |

Found and fixed:

| Severity | Finding | Fix |
|---|---|---|
| major | Every failed request was retried 3 times with growing waits, even answers that can't change (not found, paid plans only, validation, the daily limit). Offline, a screen spun for about 7 s before saying anything | `src/lib/queryClient.ts`: no retry for 4xx or unreadable replies; network and server errors retried twice |
| major | Coming back to the app didn't refresh anything: react-query's "refetch on focus" wasn't connected to Android's app state, so balances, post statuses and notifications stayed stale | `focusManager` wired to `AppState` |
| major | Composer offline said "Nothing ready to post yet. Run AutoClip…", misleading the person into thinking they had no clips | Shows "Couldn’t load your clips" with Try again |
| major | Export opened from a notification whose edit failed to load counted as ready, and showed an empty edit to export | "Couldn’t open this edit" with Try again (test in `editor.test`) |
| minor | Export opened with no project at all spun forever | "No edit open", with a way to Drafts |

## 3. Security

| Check | How | Result |
|---|---|---|
| No secrets in the bundle | Searched the exported Android bundle (`expo export`, Hermes bytecode) for key patterns: AWS, Stripe/Razorpay, Google API keys, Resend, ElevenLabs, GitHub, private keys | Clean. The only build-time values are `EXPO_PUBLIC_API_URL` and the public Google web client id. The one "SECRET" hit is React's internal `__SECRET_INTERNALS_…` symbol |
| Tokens only in the secure store | Code search for AsyncStorage / MMKV / token writes | Access and refresh tokens are only in `expo-secure-store` (Android Keystore). No AsyncStorage dependency at all |
| Every endpoint checks auth | `app/api/mobile/v1/auth-coverage.test.ts`: reads every route file (86) and fails if a handler outside the sign-in steps lacks `withMobileAuth` / `withMobileSubscriber` | Passes, and runs in CI |
| Every endpoint checks ownership | Each route's own tests query with the caller's id (projects, clips, assets, jobs, posts, voices, brand kit, billing, assistant tools, social accounts). Spot-checked `jobs/:id` (`readJob` scopes by `userId`) | OK |
| Upgrade wording in server errors | Phase 13.1's `appSafeMessage` strips "Upgrade …" from web errors before the app shows them (Play policy) | OK |

No security fixes were needed in 14.1.

## 4. Performance (from the code; numbers come in 14.2)

- **Long lists** (Projects, Drafts, Clips, Assets, Audio) use FlashList.
- **Images** go through `expo-image`, which caches to disk; thumbnails are the server's own small renders.
- **Bundle:** 5.5 MB Hermes bytecode plus 5.1 MB of assets (fonts and design images).
- **minor:** Notifications, Activity and Scheduled posts render with a plain `ScrollView`. Notifications and Activity load 30 at a time ("Show older"). Scheduled shows one window (30 days back to 90 ahead), which a person with the 10-a-day cap fills with a few hundred rows at most. Fine at today's sizes; move them to FlashList if that changes.
- **Owed on a device:** cold start time, scrolling frame rate on Projects and Assets, memory while previewing a clip.

## 5. Tests (14.2)

- **Jest + React Native Testing Library:** 20 suites, 270 tests, including both audits above.
  - Coverage: 87% of lines, 76% of branches, 77% of functions.
  - The only file under 60% is `create/uploadIo.ts`, the native file-reading layer that tests deliberately swap out. It's exercised on a device.
- **Server (Vitest):** every mobile route has tests. These include the auth coverage test and the ownership cases listed in §3.
- **Maestro flows** in `apps/mobile/.maestro/` (how to run: its README):
  - **`signup-autoclip-download.yaml`:** a fresh sign-up, the emailed code (fetched from a dev server that returns codes), then AutoClip from a link.
  - **`edit-export.yaml`:** log in, open a project's top clip in the editor, go to Export.
  - **Spending steps are off by default.** Starting AutoClip spends minutes and calls paid transcription; exporting uploads to S3. They run only with `RUN_AUTOCLIP=true` / `RUN_EXPORT=true`, against a server with its own bucket.

## 6. Owed before release: the device run (skipped 2026-10-12)

Skipped by decision to keep moving; it needs the dev build on an emulator or phone (`npx expo run:android` in `apps/mobile`, run by you; building from this session isn't allowed). The Maestro CLI was not installed: its download is 315 MB (cli-2.11.0), more than first estimated, and it waits for this run.

| Check | Status |
|---|---|
| Maestro flows run | ✅ 2026-12-07 on a real phone (Nothing Phone (2a) Plus, USB), dev build + local no-email server, spending off: **signup-autoclip-download** (sign-up → emailed code → Home → AutoClip from a link → "Generate clips") and **edit-export** (log in → project → top clip → Edit → editor → "Export video") both pass. Four earlier tries on the Pixel 7 AVD failed inside Maestro's own driver while the host had 0.4 GB free. Run with `-e DEV_SERVER=http%3A%2F%2Flocalhost%3A8081` plus `adb reverse tcp:8081 tcp:8081` and `tcp:3200`, and start Metro with `EXPO_PUBLIC_API_URL=http://localhost:3200` (`.claude/launch.json` → `mobile-metro-usb`). Run it again in 2026 with `RUN_AUTOCLIP`/`RUN_EXPORT` against a test bucket |
| TalkBack walkthrough, focus order | Not run yet (the CI a11y audit covers roles, labels and 44 pt targets) |
| Large fonts at 1.3× and 2× on screen | ✅ 1.3× on Home, Create, AutoClip, You and Settings, 2026-12-06: nothing clipped, labels shrink to fit. 2× not run |
| Cold start time, scrolling on Projects and Assets, memory while previewing a clip | Cold start on the emulator (Pixel 7 AVD, Android 15, x86 host): 4.05 s first launch, 0.78–0.86 s after. Not a real-device number. Scrolling and memory not measured |

### Sprint 1 device run (2026-12-06)

Preview build on the Pixel 7 emulator (Android 15) and the owner's phone, signed in to the owner's real account. Every tab and its sub-screens were opened: Home, Tools, Assistant, Projects, project detail, Assets, Create, AutoClip, AI Media, the editor, Social (Accounts, Calendar, Scheduled, Composer), You, Credits, Subscription, Notifications, Settings, Help, Legal, My Voices and Brand Kit. Then offline and back online.

| # | Found | Severity | Fix |
|---|---|---|---|
| 1 | "Save" said "Saved" but nothing showed in the gallery: albums go to `Pictures/`, which galleries keep out of the main timeline | Critical | Save to `DCIM/` (PR #552, confirmed on the phone) |
| 2 | Create → Editor left an empty "Untitled edit" project every time | Major | `discardIfEmpty` in `features/editor/open.ts`, called when the editor closes |
| 3 | Assets: videos without a thumbnail showed an audio waveform, and videos without a stored duration were labelled "Image" | Major (misleading) | Film/photo icon for non-audio files; the chip says Video/Audio/Image by kind. Real video thumbnails need server-side generation (follow-up) |
| 4 | Starter plan: "New post" opened a screen saying "Insights are on paid plans" | Major (wrong message, dead end) | "Social Studio is on paid plans", and New post is hidden when you can't post |
| 5 | The app declared `READ_MEDIA_VIDEO` though it no longer reads the gallery | Release risk (Play photo/video policy) | Blocked in `app.json` along with `READ_MEDIA_VISUAL_USER_SELECTED`; `granularPermissions: []` |
| — | Offline: Home and Projects show "No connection · Try again" and recover when back online | OK | — |
| — | Push, Google sign-in, email login, share (owner's phone) | OK | — |
| 6 | Sign-up terms checkbox: the whole row (box and the Terms/Privacy links) was one checkbox, so TalkBack couldn't reach the links and a tap on the row's middle opened the Terms page instead of ticking the box (found by Maestro on the phone) | Major (a11y) | `components/Checkbox.tsx`: with a rich label the box is the checkbox (44 pt via hitSlop) and the label sits beside it; plain-text labels unchanged |

Minor, not fixed: My Voices lists 24 narrators while the web catalogue has 222 ("Browse all" opens the full list; check that the first page is the right one); content scrolls visibly behind the transparent status bar on Home.

### Sprint 12 device run (2026-12-13)

Nothing Phone (2a) Plus, Android 17, USB. Development build against a local server with a throwaway database and a fake S3 (nothing real uploaded or spent), plus the preview (release) build.

| Check | Result |
|---|---|
| Cold start (release build) | 1.12 s first launch, then 0.61–0.66 s to the first screen (target ≤ 2.5 s) |
| Background upload | ✅ 135,714,351 bytes arrived whole with the app closed, the screen off and Doze forced. The service shows "Uploading … %" and stops after |
| Upload after the app is killed | ✅ Resumes from the last finished part |
| Share a link, a video (Google Photos), an image, YouTube, a file we can't read | ✅ Filled in, or a clear message. A 129 MB video is ready in under 2 s |
| Share with the app closed (release build) | ✅ No crash. **Owed: finish it signed in** |
| Save a clip to the gallery, share a clip's captions | ✅ DCIM; `.srt` opens in the share sheet |
| Text at 1.3×, a 16:9 phone, a 750 dp wide screen | ✅ |
| Every new screen of Sprint 12 | ✅ |

**Owed:** a budget and a flagship phone, Android 10–12 gallery save, TalkBack walk-through, scrolling frame rate, facecam framing compared with the web, a save on 3 real web projects, a live upload checked in Content review, and reset-password links (needs `ANDROID_APP_CERT_SHA256`; the EAS upload key's SHA-256 is `31:6D:CE:9C:E5:03:59:05:75:CD:7E:A0:22:62:D4:40:7A:77:09:FD:14:18:4A:8E:D1:B7:FC:2E:6A:D0:B0:50`, and Play adds its own signing key's).
