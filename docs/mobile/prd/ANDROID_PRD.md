# Clipiro for Android — Product Requirements Document

| | |
|---|---|
| Version | 1.0 (draft for approval) |
| Date | 2026-12-05 |
| Status | **Waiting for approval.** Nothing in here has been built from this PRD yet. |
| Companion docs | [Codebase audit](ANDROID_CODEBASE_AUDIT.md) · [Parity matrix](ANDROID_FEATURE_PARITY_MATRIX.md) · [API integration](ANDROID_API_INTEGRATION.md) · [UI/UX plan](ANDROID_UI_UX_PLAN.md) · [Roadmap](ANDROID_DEVELOPMENT_ROADMAP.md) · [Testing & release](ANDROID_TESTING_AND_RELEASE.md) · [Implementation tasks](ANDROID_IMPLEMENTATION_TASKS.md) |
| Earlier mobile docs (still valid) | `docs/mobile/ARCHITECTURE.md`, `BILLING.md`, `SCHEDULING.md`, `QA.md`, `RELEASE.md`, `ROUTES.md` |

Every statement in this document is one of three kinds:

- **[V] Verified.** Checked in the repository or against production on 2026-12-05.
- **[A] Assumption.** Not checked; reasoned from context.
- **[R] Recommendation.** A proposal that needs your approval.

---

## 1. Executive summary

Clipiro already has a nearly complete Android app **[V]**:

- It is built with Expo SDK 57 / React Native 0.86 in `apps/mobile`.
- It uses 87 mobile API routes under `/api/mobile/v1`, which are deployed to production.
- All 16 playbook phases are merged (PRs #286–#335).
- Type check, lint, 274 tests and the Android bundle export all pass.

The gap is no longer "build the app". Four kinds of work remain:

1. **It has never run on a device.** No EAS or Gradle build has been produced. Push notifications, Google sign-in and crash reporting all wait on Firebase, Google Cloud and Sentry setup.
2. **It has fallen ~7 weeks behind the web.** Since the app was finished, the web gained AutoClip 4:5, AI B-roll, zoom styles and facecam layouts, plus Auto Edit, Photo Editor, clip dubbing, the editor's AI video tools and 4K export.
3. **Play policy gaps remain:** no in-app reporting of AI output, a `READ_MEDIA_VIDEO` declaration, YouTube-link import, and verification of `youtube.upload`.
4. **There is no in-app monetisation.** This is deliberate: BILLING.md B1 chose read-only at launch.

**Recommendation [R]:** keep the current stack and code, with no rewrite and no migration to Kotlin. Ship a **P0 launch** in about **4–5 engineer-weeks** of work plus Google review time:

- device bring-up,
- catching AutoClip up with the web,
- Play compliance,
- closed / internal testing.

Then add the P1 features (Auto Edit, Photo Editor, dubbing, share-to-Clipiro, low-balance pushes) and decide on Play Billing using real usage data.

## 2. Product vision

> A creator records or downloads a long video on their phone, and within minutes has captioned, well-framed vertical clips ready to post, with the same account, balance and projects they have on clipiro.com.

The app extends the web product. It does not replace it. Heavy editing (multi-track pro timeline, colour grading, XML/EDL export) stays on the web. The phone gets fast creation, review, light edits, posting and status tracking.

## 3. Business objectives

| # | Objective | Measure |
|---|---|---|
| O1 | Reach creators who mostly work on a phone (most of the Indian creator market **[A]**) | Android installs; share of new sign-ups whose source is `android` |
| O2 | Increase activation | Share of new users with a successful AutoClip export within 24 h |
| O3 | Increase retention of web users | Web users who also use the app; D30 retention for dual-platform users vs web-only |
| O4 | Protect revenue and margin | No duplicate charges; credit refunds on failures; app usage paid from the same ledger |
| O5 | Keep compliance risk at zero | No Play policy strikes; no YouTube API ToS violations |

## 4. Target audience and personas

| Persona | Need | What the app gives them |
|---|---|---|
| **Riya, a solo Reels/Shorts creator** (beginner) | Turn a 20-minute vlog into 5 Reels with no laptop | AutoClip from gallery, template captions, one-tap share |
| **Arjun, a podcaster** (2–3 speakers) | Clips where the speaking person's face is always in frame | AutoClip speaker modes (active, split), face-safe reframe, manual crop fallback |
| **Kabir, a gamer/streamer** | Clips from Twitch VODs with facecam | Twitch link import, `gaming` / `gaming_pip` layouts, facecam box |
| **Meera, a social media manager** (agency) | Approve and schedule clips for clients on the go | Projects review, Composer, Scheduled, Calendar, Insights |
| **Dev, a faceless creator** | Voiceover + image + captions | AI Voiceover, Image Generator, editor captions |
| **Sana, a pro editor** | Check renders, make quick fixes, post | Project review, light editor; the heavy timeline stays on the web |

## 5. Existing development status (summary)

The full detail is in [ANDROID_CODEBASE_AUDIT.md](ANDROID_CODEBASE_AUDIT.md).

| Area | Status |
|---|---|
| Auth (email, OTP, 2FA, Google, refresh, logout, delete) | Implemented; device testing needed; Google needs an OAuth client |
| Home, Tools, Projects, Assets | Implemented with live data; device testing needed |
| AutoClip (upload, Assets, link, settings, progress, results) | Implemented; **behind the web on settings** |
| Editor (timeline, captions, text, audio, effects, voiceover, export) | Implemented; approximate preview; fixed export settings; the web has moved on |
| AI tools (Image, Voiceover, Enhance, Vocal, Voice changer, BG remover, Face swap, Subtitle remover) | Implemented |
| Social (connect, compose, schedule, auto-post YouTube, insights) | Implemented |
| AI Assistant | Implemented |
| Billing | Read-only by decision (cancel, resume, invoices) |
| Push / Sentry | Implemented; **not configured** (no Firebase, EAS project or DSN) |
| Device QA | **Not done** |

## 6. Scope

### 6.1 In scope for the Play launch (P0)

- Everything already built, after device testing.
- AutoClip catch-up with the web.
- In-app reporting of AI output.
- Play compliance items.
- Push, crash reporting and Google sign-in configured.
- Store listing.

### 6.2 Early release (P1, within ~6 weeks of launch)

- Share-to-Clipiro (Android share sheet).
- Auto Edit.
- AI Photo Editor.
- Clip dubbing.
- Brainstormer.
- Editor AI clip tools (dub, remove subtitles, voice changer).
- Low-balance, renewal and expiry pushes.
- Project rename.
- 4K export for Pro and above.

### 6.3 Advanced (P2)

- Google Play Billing, with India alternative billing, if D1 changes.
- Caption Studio custom templates.
- Free utilities (compressor, MP3, balancer).
- Voice cloning, if ElevenLabs allows it.
- Manual crop/reframe editor per clip.
- Upload foreground service.

### 6.4 Future (P3)

- Light theme.
- Tablet layouts.
- iOS. The Expo codebase is cross-platform, but iOS isn't planned.
- Automated Instagram/Facebook posting (needs Meta App Review).
- Offline editing.

### 6.5 Out of scope (and why)

| Item | Why |
|---|---|
| YouTube Downloader, Instagram Downloader | Google Play removes apps that download YouTube content; the decision of 2026-10-10 stands **[V]** (`lib/mobile/account.ts:268`) |
| AI Video Generator, AI Avatar, Text/Script/Image-to-Video, Split Screen product | Removed from the web product (PR #257, 2026-09-27; PRs #223–#225) **[V]**. The PRD prompt lists them "if supported": they aren't |
| "AI Creator" | No product by that name exists in the repo **[V]** (searched routes and tool catalogue) |
| TikTok | Not available in India; excluded by the 2026-10-01 decision **[V]** |
| A WebView wrapper of clipiro.com | Already rejected: the native app exists |
| Separate account, credit ledger or AI pipeline for mobile | One ecosystem: the app uses the web's `User`, `CreditTransaction`, `MinuteTransaction`, render queue and S3 bucket **[V]** |

## 7. Discrepancies: public website vs code

| Topic | Website / prompt says | Code says | Resolution |
|---|---|---|---|
| AI Video Generator | Listed in the PRD prompt | Removed 2026-09-27 | Out of scope |
| Light mode | The prompt asks for light + dark | Dark only by design system (`AGENTS.md`, `app.json`) | D6: stay dark for v1 |
| Downloaders | Listed as free tools on the web | Excluded from the app | Keep excluded |
| Stack | "Next.js, React, Node.js" | Next.js (custom version; `AGENTS.md` warns of breaking changes), React 19, Prisma 7 + Supabase Postgres, BullMQ/Redis queues (prod `RENDER_QUEUE_DRIVER=in-process`), S3 (private bucket, presigned URLs), Razorpay, ElevenLabs, fal, Gemini, ffmpeg | Documented in §11 |
| Free plan | Varies by page | `PLANS[0]` "Starter": 10 minutes + 10 credits a month, watermarked **[V]** (`packages/shared/src/schemas/account.ts`) | The server `/plans` is the authority |
| Homepage features | AutoClip, Caption Studio, Photo Editor, dubbing **[V]** (homepage HTML) | Photo Editor and dubbing are web-only today | P1 |

## 8. Functional requirements

Each requirement has an ID. Status: **E** = exists (needs device test), **G** = gap to build, **D** = needs a decision. Acceptance criteria for the major ones are in [ANDROID_TESTING_AND_RELEASE.md](ANDROID_TESTING_AND_RELEASE.md) §3.

### 8.1 Authentication and onboarding (AUTH)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| AUTH-001 | Splash → onboarding (4 screens) on first launch only | E | P0 |
| AUTH-002 | Email sign-up with 6-digit OTP, resend with cooldown | E | P0 |
| AUTH-003 | Email login; an unverified email goes to the OTP step | E | P0 |
| AUTH-004 | TOTP two-factor step when enabled on the account | E | P1 |
| AUTH-005 | Google sign-in, linked to an existing web account with the same email | E (blocked: OAuth client) | P0 |
| AUTH-006 | Forgot password sends the web reset email; the reset completes on the web | E | P1 |
| AUTH-007 | Session kept in secure storage; 1 h access token, rotating 60-day refresh; silent refresh on 401 | E | P0 |
| AUTH-008 | Logout revokes the refresh token and deletes this device's push token | E | P0 |
| AUTH-009 | Account deletion in app (step-up code) + public `/delete-account` | E | P0 |
| AUTH-010 | Reactivate a deactivated account at login | E | P1 |
| AUTH-011 | Open password-reset links in the app (Android App Links) | G | P2 |

### 8.2 Home (HOME)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| HOME-001 | Greeting, plan badge, AI credits and Clip Minutes from `/home` (no static numbers) | E | P0 |
| HOME-002 | AutoClip launch card (upload, Assets, link) | E | P0 |
| HOME-003 | Continue: recent projects with live render progress | E | P0 |
| HOME-004 | Active jobs strip | E | P0 |
| HOME-005 | Tool grid from `/tools` (live prices, kill switches) | E | P0 |
| HOME-006 | Feature announcements (`FeatureAnnouncement` table) | G | P2 |
| HOME-007 | No buy/upgrade buttons while billing is read-only; neutral "manage your plan on the web" only where Play allows | E | P0 |

### 8.3 AutoClip, the flagship (AUTO)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| AUTO-001 | Upload a video from the device (system document picker), validated for type, size and plan length before upload | E | P0 |
| AUTO-002 | Multipart upload with progress; resumes when the app returns after being killed or backgrounded | E | P0 |
| AUTO-003 | Pick a source from Assets | E | P0 |
| AUTO-004 | Paste a link (Twitch, Vimeo, Loom, Drive, Dropbox; **YouTube per D3**) | E / D | P0 |
| AUTO-005 | Receive a video file or link through the Android share sheet | G | P1 |
| AUTO-006 | Show estimated Clip Minutes (`ceil(sec/60)`) and the balance before Generate; shortfall sheet offers paying the overflow in credits (3 min per credit) | E | P0 |
| AUTO-007 | Settings: clip length, count (1–20), captions template, instructions (≤500 chars), silence/filler removal | E | P0 |
| AUTO-008 | Aspect ratios 9:16, 16:9, 1:1 **and 4:5** | G (4:5 missing) | P0 |
| AUTO-009 | Reframe: smart auto reframe, preset, zoom strength, **zoom style**, smoothness, tracking speed | G (zoom style missing) | P0 |
| AUTO-010 | Speaker modes: auto, single, split, active, gaming, gaming_pip, fit; **facecam box picker** for gaming layouts | G (facecam box missing) | P0 |
| AUTO-011 | AI B-roll switch (`aiVideoBroll`), animated captions switch (`animatedCaptions`), each with its price/plan gate | G | P0 |
| AUTO-012 | One Generate = one job; idempotent against double taps and retries | E (server claim + client key) | P0 |
| AUTO-013 | Progress screen; you can leave the app; push on done/failed | E (push blocked: setup) | P0 |
| AUTO-014 | Results: clips with score, duration, preview, star, retry failed clip | E | P0 |
| AUTO-015 | Save a clip to the gallery; share the MP4 | E (D4) | P0 |
| AUTO-016 | Open a clip in the editor for caption/text/trim fixes | E | P1 |
| AUTO-017 | Failed run: clear reason, minutes refunded by the server, Retry | E (server) | P0 |
| AUTO-018 | Per-clip manual reframe (drag the crop window, change layout) and re-render | G | P2 |
| AUTO-019 | Projects made on the web appear in the app and the reverse (one database) | E | P0 |

**Face-safe reframing (critical requirement).** The backend already has:

- speaker modes: active-speaker, split, single, gaming, gaming_pip, fit (`lib/speaker-modes.ts`);
- layout templates per video type that need no face tracking (PR #482-era, `c63bba13`);
- content-aware fallbacks when no face is found (`1061b803`);
- jump-zoom (#476);
- a 2026-11-24/25 reframe rebuild (#494–#498).

**[V]** for existence; quality is **not measured here**. Requirements:

| ID | Requirement | Status |
|---|---|---|
| AUTO-020 | Default `speakerMode=auto` picks active-speaker for 2+ faces and falls back to center/fit when no face is detected | Backend E; needs a quality test set |
| AUTO-021 | No vertical output may crop the active speaker's face. Measure on a 20-video test set (podcasts, interviews, walking vlogs, gaming): **≥95% of speaking-face frames fully inside the frame** [R] | G (test set + metric) |
| AUTO-022 | Camera moves are smoothed (the smoothness setting); no jitter above the threshold in the test set | Backend E; measure |
| AUTO-023 | Split-screen layout for 2 people when both talk within a short window | Backend E |
| AUTO-024 | The app shows the layout used per clip and lets the person switch layout and re-render (AUTO-018) | G (P2) |

### 8.4 Editor (EDIT)

**Recommendation [R]:** keep the **current light editor** for launch. Don't port the web's pro timeline (keyframes, scopes, XML) to the phone. Phones are slow at frame-accurate multi-track preview, and the web is the right place for it.

| ID | Requirement | Status | Priority |
|---|---|---|---|
| EDIT-001 | Open any project's editor document (web-made too); versioned save; no data loss on round-trip | E / **needs a round-trip test** | P0 |
| EDIT-002 | Trim, split, delete, reorder clips; undo/redo; autosave | E | P1 |
| EDIT-003 | Captions: generate, edit text, template, translate | E | P1 |
| EDIT-004 | Text overlays, audio (music, volume), voiceover, stock and Assets media | E | P1 |
| EDIT-005 | Export at 1080p30 (Starter: 720p + watermark); result saved to Assets | E | P1 |
| EDIT-006 | 4K export for Pro and above (≤5 min), same as the web | G | P2 |
| EDIT-007 | Clip AI tools: Dub, Remove subtitles, Voice changer (now "Soon") | G | P1 |
| EDIT-008 | Fields only the web editor understands (keyframes, colour, tracking) are preserved unchanged when the phone saves | G (verify/fix) | P0 |

### 8.5 Captions / Caption Studio (CAP)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| CAP-001 | AutoClip caption template picker from the 150-template catalogue (`CAPTION_TEMPLATE_CATALOG`), with plan tiers | E | P0 |
| CAP-002 | Word-level caption text edit in the editor | E | P1 |
| CAP-003 | Caption translation | E | P1 |
| CAP-004 | Burned-in captions on export | E | P1 |
| CAP-005 | Custom caption templates (Caption Studio: font, colours, highlight, position) synced with the web `UserCaptionTemplate` | G | P2 |
| CAP-006 | SRT/VTT export | E (Sprint 12) | P3 |

### 8.6 AI tools (TOOL)

The per-tool inputs, outputs, credits, states and errors are in [ANDROID_FEATURE_PARITY_MATRIX.md](ANDROID_FEATURE_PARITY_MATRIX.md) §3.

| ID | Requirement | Status | Priority |
|---|---|---|---|
| TOOL-001 | Image Generator, Voiceover, Speech Enhancer, Vocal Remover, Voice Changer, Background Remover, Face Swap (consent on every run), Subtitle Remover: results saved to Assets, credits from the shared ledger, refund on failure | E | P0 |
| TOOL-002 | **Report this output** on every AI result and Assistant reply → admin Content review queue (`/admin/content/review`) | G | **P0 (Play policy)** |
| TOOL-003 | AI Photo Editor | G | P1 |
| TOOL-004 | Brainstormer | G | P1 |
| TOOL-005 | Clip dubbing (29 languages) from a clip's sheet | G | P1 |
| TOOL-006 | Auto Edit (raw footage → edited video) as a job | G | P1 |
| TOOL-007 | Voice cloning (behind `VOICE_CLONING_ENABLED`) | E (off) | P2 |
| TOOL-008 | Upload moderation applies to app uploads too (Rekognition, `lib/asset-moderation.ts`) | E (server, shared path) — verify | P0 |

### 8.7 Free utilities (UTIL)

| ID | Requirement | Recommendation | Priority |
|---|---|---|---|
| UTIL-001 | Cut & Crop | Already routes to the editor | E |
| UTIL-002 | Video Compressor | **Server** (reuse `/api/tools/video-compressor`). On-device ffmpeg adds ~20–40 MB to the app [A] and needs a native module | P2 |
| UTIL-003 | MP3 Converter | Server | P2 |
| UTIL-004 | Audio Balancer | Server | P2 |
| UTIL-005 | YouTube / Instagram Downloader | **Excluded** | — |

### 8.8 Projects and Assets (PROJ)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| PROJ-001 | Projects list: search, sort, drafts, shape chips (Shorts & Reels / Videos / Square), bulk delete (≤50) | E | P0 |
| PROJ-002 | Status filters: processing, failed | E (built in Sprint 12; it was missing) | P1 |
| PROJ-003 | Rename project | G | P1 |
| PROJ-004 | Duplicate project | E (editor projects; Sprint 12) | P3 |
| PROJ-005 | Assets: folders, storage meter, audio, AI assets, upload queue, archive → delete | E | P0 |
| PROJ-006 | Clip collections (web `ClipCollection`) | E (Sprint 12) | P3 |

### 8.9 Subscription and billing (BILL)

Policy research (2026-12-05, sources in [ANDROID_TESTING_AND_RELEASE.md](ANDROID_TESTING_AND_RELEASE.md) §6):

- Digital goods sold inside a Play app must use Play Billing, or an approved alternative.
- In **India**, alternative billing is allowed **alongside** Play Billing, with a service fee 4 points lower (for example 15%→11%, 30%→26%).
- An app that only gives access to things bought elsewhere, and doesn't steer users to buy, is allowed. This is the current read-only design.

| ID | Requirement | Status | Priority |
|---|---|---|---|
| BILL-001 | Show plan, renewal date, balances, usage history from the server (authoritative) | E | P0 |
| BILL-002 | Cancel / resume subscription; invoices + PDF | E | P0 |
| BILL-003 | No prices, packs or buy/upgrade buttons, and no links to web checkout | E | P0 |
| BILL-004 | Neutral out-of-balance message ("You don't have enough Clip Minutes for this video") | E | P0 |
| BILL-005 | Play Billing for subscriptions + consumable packs, server-verified (Play Developer API + RTDN), granting into the **same** ledger with an idempotency key = `purchaseToken` | G (D1) | P2 |
| BILL-006 | India alternative billing (Razorpay) offered next to Play Billing | G (D1) | P2 |
| BILL-007 | Cross-store sync: a Razorpay subscriber sees Pro in the app; a Play subscriber sees Pro on the web; never two active subscriptions | G (with BILL-005) | P2 |

### 8.10 Notifications (NOTIF)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| NOTIF-001 | Push via Expo → FCM: AutoClip done/failed, export done/failed, post published/failed/needs reconnect/your turn, payment failed, subscription halted | E (blocked: Firebase) | P0 |
| NOTIF-002 | Each push deep-links to its screen (`appHref`) | E | P0 |
| NOTIF-003 | Per-type toggles (phone sends them with its token; the server respects them) | E | P0 |
| NOTIF-004 | Low balance, renewal coming, plan expired, upload finished pushes | G | P1 |
| NOTIF-005 | Product announcements push (opt-in, off by default) | E (Sprint 12) | P2 |
| NOTIF-006 | Android 13+ notification permission asked after the first Generate, not at launch | E (verify) | P0 |

### 8.11 Profile and settings (PROF)

| ID | Requirement | Status | Priority |
|---|---|---|---|
| PROF-001 | Account info, avatar, language, email preferences (server) | E | P0 |
| PROF-002 | Phone-only preferences: default ratio, caption template, autoplay | E | P1 |
| PROF-003 | Brand kit (colours, logo from Assets) | E | P1 |
| PROF-004 | Help, contact form, Privacy, Terms, Refund, app version | E | P0 |
| PROF-005 | Storage use | E | P1 |
| PROF-006 | Light theme | D6 | P3 |

### 8.12 Motion (MOTION) — added 2026-12-13, **waiting for approval of the demo**

Asked for by the owner: motion in every feature, onboarding first. Today only skeletons, toggles, toasts and slide-up modals move. Demo of everything below: `design/motion/index.html` (open it in a browser). Sprints 13–15 of the sprint plan build it.

| ID | Requirement | State | Pri |
|---|---|---|---|
| MOTION-001 | The splash's photo wall never stops: column 1 moves up, column 2 down, column 3 up, in an endless loop with no jump. The same wall carries on behind all four onboarding pages and the sign-in screens | G | P0 |
| MOTION-002 | Onboarding: the logo card shrinks into the header; each page's hero builds itself (cards pop in, scores count up, caption words light up, bars grow); the step dots stretch | G | P0 |
| MOTION-003 | Home: the AutoClip card uses the same three moving columns; sections arrive one after another; numbers count up; rings and bars fill | G | P0 |
| MOTION-004 | **Every Home section opens in detail**: the card grows into its detail screen and shrinks back on Back. New detail screens: Clip minutes, Active projects, Creator level, Earn credits. Existing screens reused: AutoClip, AI credits, Clips, each tool | G | P0 |
| MOTION-005 | Shared pieces, so every screen gets them: press feedback on every button, card and chip; gliding tab and filter highlight; sheets that spring up with their rows following; messages that drop in; placeholders that melt into content | G | P0 |
| MOTION-006 | Lists and grids (Projects, Clips, Assets, Collections): cards deal in on first load only, never again while scrolling; duplicate slides out of the original; delete closes the gap | G | P1 |
| MOTION-007 | AutoClip: the upload bar, the run's scanning light, clips arriving with their scores | G | P1 |
| MOTION-008 | Editor: panel changes, cue highlight, export progress. The timeline itself stays as it is | G | P1 |
| MOTION-009 | Tools: image results wipe in, voice waveforms move, before/after slides | G | P1 |
| MOTION-010 | Social, You, Assistant: posting, calendar changes, charts drawing, replies typing in | G | P2 |
| MOTION-011 | Limits: only position, size and opacity move, on the UI thread (Reanimated 4, already installed). Taps answer in under 100 ms, screens open in 350–450 ms, nothing blocks a tap. Loops stop when the screen is hidden, the app is in the background, or battery saver is on. With Android's "Remove animations" on, screens fade and the wall stands still | G | P0 |

**What each Home section opens**

| Section | Opens | Data |
|---|---|---|
| AutoClip | AutoClip setup | exists |
| Clip minutes | **New:** ring, minutes used per day, what used them | `/me` + `/me/activity`; a 7-day total per day is a small server addition |
| AI credits | Credits screen, plus use by tool | `/me/activity`; the split by tool is a small server addition |
| Total clips | Clips screen; a clip opens its sheet | exists |
| Active projects | **New:** rendering first with live progress, then drafts | `/projects?status=processing` + `?drafts=1` (Sprint 12) |
| Creator level | **New:** level ring and the real tasks that give XP (`lib/quest-config.ts`). "Upgrade your plan" is left out: the app has no upgrade prompts (BILL-003) | small server addition |
| Each tool | That tool's screen | exists |
| Earn credits | **New:** how the referral programme works, and the share link. Today it says "coming soon" | the web's affiliate data, through a new route |

## 9. Non-functional requirements

These are summarised here. Targets are in [ANDROID_TESTING_AND_RELEASE.md](ANDROID_TESTING_AND_RELEASE.md) §4. **All performance numbers are proposed targets. Nothing has been measured yet.**

| ID | Area | Requirement |
|---|---|---|
| NFR-001 | Startup | Cold start to interactive Home ≤ 2.5 s on a mid-range device (Snapdragon 6-series, 6 GB) and ≤ 4 s on budget (4 GB) |
| NFR-002 | Scrolling | Projects/Assets lists ≥ 55 fps median on mid-range |
| NFR-003 | Stability | Crash-free sessions ≥ 99.5%, ANR rate < 0.47% (Play's bad-behaviour threshold) |
| NFR-004 | Size | Download size ≤ 40 MB (AAB split) |
| NFR-005 | Network | Every screen works on 3G-like links (400 kbps, 300 ms RTT) with skeletons and retries |
| NFR-006 | Uploads | A 2 GB upload survives app kill and network loss, resuming from the last completed part |
| NFR-007 | Accessibility | TalkBack labels on every control, 44 pt targets, no clipping at 1.3× font scale (CI audits exist) |
| NFR-008 | Security | No secrets in the app; Keystore-backed token storage; every API checks ownership on the server |

## 10. User journeys

```mermaid
flowchart LR
  A[Install from Play] --> B[Onboarding]
  B --> C{Have account?}
  C -- No --> D[Sign up email/Google] --> E[OTP]
  C -- Yes --> F[Log in]
  E --> H[Home]
  F --> H
  H --> I[AutoClip: pick video]
  I --> J[Upload with progress]
  J --> K[Settings + minutes estimate]
  K --> L[Generate]
  L --> M[Progress screen / leave app]
  M -->|push| N[Project: clips]
  N --> O[Preview, star]
  O --> P[Save to gallery / Share]
  O --> Q[Post to YouTube / schedule]
  O --> R[Quick edit in editor]
```

```mermaid
sequenceDiagram
  participant P as Phone
  participant S as clipiro.com /api/mobile/v1
  participant Q as Render queue
  participant F as FCM via Expo
  P->>S: POST /uploads (init) → part URLs
  P->>S3: PUT parts (resumable)
  P->>S: POST /uploads/complete → assetId
  P->>S: POST /jobs {type:autoclip, assetId, settings, idempotencyKey}
  S->>Q: enqueue (claims project, minutes charged at pick)
  S-->>P: jobId
  P->>S: GET /jobs/:id (poll while open)
  Q-->>S: clips ready → notify
  S->>F: push autoclip_render_complete
  F-->>P: notification → deep link /projects/:id
```

## 11. Technical architecture

The full version is in [ANDROID_API_INTEGRATION.md](ANDROID_API_INTEGRATION.md) §1.

```mermaid
flowchart TB
  subgraph Phone[Android app — Expo / React Native]
    UI[Expo Router screens] --> RQ[TanStack Query]
    RQ --> API[ApiClient + Bearer]
    UI --> ZS[zustand stores]
    API --> SS[(SecureStore / Keystore)]
  end
  subgraph Web[clipiro.com — Next.js on Hostinger]
    MV1[/api/mobile/v1 wrappers/] --> WEB[web route handlers]
    WEB --> LIB[lib: credits, minutes, autoclip-start, tools, notify, push]
  end
  API -->|HTTPS| MV1
  Phone -->|presigned PUT/GET| S3[(AWS S3 private bucket)]
  LIB --> DB[(Supabase Postgres via Prisma)]
  LIB --> RQUEUE[Render/AI queues]
  RQUEUE --> AI[Gemini · fal · ElevenLabs · ffmpeg]
  LIB --> PUSH[Expo push → FCM]
  PUSH --> Phone
```

**Framework decision [R]: stay on Expo / React Native.**

| Option | For | Against | Verdict |
|---|---|---|---|
| **Keep Expo / RN (current)** | ~60 routes, 274 tests and 87 API routes already done; shares zod schemas and the `TimelineDoc` with the web; EAS builds, OTA fixes; targetSdk 36 already | Phone-side video editing is limited (preview approximated); native modules needed for any on-device processing | **Keep** |
| Rewrite in Kotlin + Compose + Media3 | Best video performance; Media3 Transformer for on-device edits | 3–5 months to reach today's feature set [A]; duplicates schemas; a second codebase for one developer | Reject: all heavy work is on the server anyway |
| Flutter / Capacitor / WebView | — | Rewrite with no gain, or worse UX | Reject |

**Android-native capabilities, used through Expo:**

| Capability | How |
|---|---|
| Keystore | `expo-secure-store` |
| Photo Picker / document picker | `expo-document-picker`, `expo-image-picker` (camera off) |
| MediaStore | `expo-media-library` (granular `video`) |
| Playback | `expo-video`, which is built on Media3 ExoPlayer |
| WorkManager | **Not used**. Uploads resume on return. A foreground-service upload is P2 (UPLOAD-T2) |

**Environments:**

| Build | API | Distribution |
|---|---|---|
| `development` | `http://10.0.2.2:3200` | Internal APK |
| `preview` | prod API | Internal APK |
| `production` | prod API | AAB → Play internal track |

There's **no staging server [V/A]**. A `staging.clipiro.com` would be a P2 recommendation; for now, test accounts on prod.

## 12. Monetisation

- Today: read-only; purchases on the web carry over (BILLING.md, approved 2026-10-10).
- The P2 decision (D1) depends on data: if more than X% of app-only users hit "out of minutes" in the first 30 days, build Play Billing + India alternative billing (BILL-005..007).

  - The server stays the only source of truth.
  - A Play purchase token is verified on the server, then granted through the same `grant:*` ledger entries with an idempotency key.
  - Refunds and chargebacks come through RTDN `voided` notifications and reverse the grant.

## 13. Security

Details are in [ANDROID_TESTING_AND_RELEASE.md](ANDROID_TESTING_AND_RELEASE.md) §5. Existing controls **[V in code]**:

- Bearer access tokens with rotating refresh tokens.
- Ownership checks in every `lib/mobile/*` builder (by `userId`).
- Private S3 bucket with presigned URLs.
- Rate limits (`withRateLimit`).
- Idempotency keys on jobs.
- Server-side credit charging with refunds on failure.
- Upload moderation.
- `allowBackup=false`.
- Blocked permissions: camera, microphone, overlay, images, audio, media location.

Gap: AI output reporting (TOOL-002).

## 14. Analytics

- Existing: `POST /api/mobile/v1/events` → `AppEventDaily` (counts only, no identity).
- Server-side truth for money and processing: `CreditTransaction`, `MinuteTransaction`, `Generation`, `Project`.
- Add **[R]**: a `client` dimension (`web` | `android`) on `UserEvent` / `LoginEvent` and on job creation, so the admin dashboard can split web vs Android without tracking individuals across apps.
- KPIs and funnels: [ANDROID_TESTING_AND_RELEASE.md](ANDROID_TESTING_AND_RELEASE.md) §7.

## 15. Success metrics (first 90 days) [R]

| Metric | Target |
|---|---|
| Activation: sign-up → first successful AutoClip export ≤ 24 h | ≥ 35% |
| Time to first export (median) | ≤ 15 min after install |
| AutoClip processing success rate | ≥ 97% |
| D7 / D30 retention (Android) | ≥ 25% / ≥ 12% |
| Crash-free sessions | ≥ 99.5% |
| Play rating | ≥ 4.3 |
| Paid conversion of Android-originated users (via web purchase) | Baseline in month 1, then set the target |

## 16. Risks and dependencies

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | First native build surfaces many device-only bugs | High | Medium | M0 is dedicated to bring-up; Maestro flows exist |
| R2 | YouTube upload quota (100 a day, server cap 90) runs out after launch | Low | Medium | Watch daily usage; file the quota form near 100 a day; "your turn" fallback when the cap is reached |
| R3 | YouTube link import in AutoClip is treated as "downloading YouTube content" by Play review | Medium | **High** (removal) | D3: hide YouTube links in the Play build at launch, or limit them to the person's own connected channel |
| R4 | `READ_MEDIA_VIDEO` declaration refused | Medium | Medium | Fallback: save to MediaStore without the album (no read permission needed on Android 10+) |
| R5 | `youtube.upload` OAuth verification pending → "unverified app" screen | Medium | Medium | Start verification now (the privacy policy is ready) |
| R6 | Read-only billing limits revenue from app-only users | Medium | Medium | Measure; D1 at day 30 |
| R7 | Editor round-trip loses web-only fields | Medium | High (user data) | EDIT-008 test before launch |
| R8 | Single developer, so serial delivery | High | Medium | Strict P0 scope |
| R9 | AI misuse (face swap, voice) | Medium | High | Consent (exists), moderation (exists), reporting (TOOL-002), Play's 2026 rules against non-consensual intimate imagery |

**External dependencies (owner: you):**

- Google Play organisation developer account.
- EAS project.
- Firebase project + `google-services.json` + FCM V1 key.
- Google Cloud Android OAuth clients (upload-key SHA-1 + Play app-signing SHA-1).
- Sentry DSN.
- YouTube quota form.
- OAuth verification.
- Store assets.

## 17. Open product decisions (need your answer)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| **D1** | In-app purchases at launch? | A: read-only (current) · B: Play Billing · C: Play Billing + India alternative billing | **A now**, review at day 30 |
| **D2** | Bottom navigation | A: keep Home · Projects · Create · Social · You · B: the prompt's Home · Tools · Create · Projects · Profile | **A.** Tools are reachable from Home and Create; Social posting is a differentiator. Details: UI/UX plan §2 |
| **D3** | YouTube links in AutoClip (Play build) | A: hide YouTube in the Play build · B: only the person's own connected channel · C: keep all | **A at launch**, B later |
| **D4** | Gallery save permission | A: keep `READ_MEDIA_VIDEO` + declaration · B: drop it, save without the album | **B.** Less review risk; a small code change |
| **D5** | P1 feature order | Auto Edit · Photo Editor · Dubbing · Share-to-Clipiro · Brainstormer | Share-to-Clipiro → Dubbing → Auto Edit → Photo Editor → Brainstormer |
| **D6** | Light theme | A: dark only · B: add light | **A** (design system is dark-only) |
| **D7** | Voice cloning | Check that the ElevenLabs Starter plan allows Instant Voice Cloning, then switch it on | Check first |
| **D8** | Free utilities processing | Server vs on-device | **Server** (P2) |

## 18. Launch requirements

The full checklist is in [ANDROID_TESTING_AND_RELEASE.md](ANDROID_TESTING_AND_RELEASE.md) §6. In short, all of these must be true:

- every P0 requirement passes on 3 real devices (budget, mid-range, flagship);
- Firebase, Sentry and Google sign-in are configured;
- Data safety, content rating, AI policy and permissions declarations are submitted;
- the internal track has run for at least 7 days with at least 5 testers;
- the staged rollout starts at 10%.
