# Clipiro Android — UI/UX Plan

Date: 2026-12-05.

**This plan builds on the existing design. It does not replace it.** The 50-screen design handoff is final and was already built:

| What | Where |
|---|---|
| Screen checklist and data needs | `design/SCREENS.md` |
| Exact layouts at 412 px | `design/screens/*.html` |
| Rendered screens | `design/png/*.png` |
| Live route table | `docs/mobile/ROUTES.md` |
| Rules | `docs/mobile/CLAUDE.md` |

This document adds three things: the evaluation the PRD asked for, specs for the **new** screens and sheets the gaps need, and acceptance criteria for the key flows.

## 1. Design system (existing, keep it)

| Token / rule | Value | Source |
|---|---|---|
| Theme | **Dark only.** Background `#050908`, panels `#0b1210` / `#101815` | `packages/shared/src/tokens.ts`, `docs/mobile/CLAUDE.md` |
| Accent | Emerald `#00a968` / bright `#20d68a`: accents, selection, links, progress | same |
| Primary action | Lime `#c8ff55` (text `#071006`), **one per screen only** | same |
| Status | Warning `#f5b544`, error `#ff6b6b`, info `#4ea8ff` | same |
| Type | Geist, plus Geist Mono for timecodes. Body 15, minimum 11 | `@expo-google-fonts/geist` |
| Radii | Fields 12, tiles 16, cards 24, buttons and pills fully round | tokens |
| Drift guard | `lib/mobile-tokens.test.ts` fails CI if the mobile tokens drift from `app/globals.css` | **[V]** |
| Components | `apps/mobile/src/components` (Button, Card, Sheet, Toast, Skeleton, EmptyState, StatusBadge, FilterPills, Slider, ToggleRow, SettingTile, Icon…) | **[V]** |
| Interaction | Floating pill tab bar, bottom sheets, skeletons, toasts (each replaces the previous), haptics | built |
| Accessibility | ≥44 pt targets, labels on every control, no clipping at 1.3× font. Audited in CI by `a11y.audit.test.tsx` across 51 screens | **[V]** |

**Light theme (D6):** not recommended. The web product and the brand are dark-only, and a second theme would double the visual QA.

**Edge-to-edge:** Android 15+ enforces edge-to-edge when the app targets SDK 35 or higher, and this app targets 36. Screens already use `react-native-safe-area-context` insets. Verify on device that the tab bar and the editor timeline aren't hidden under the gesture bar (QA-UI-03).

**Predictive back:** `predictiveBackGestureEnabled: false` in `app.json`. Keep it off for v1, because the editor panels use `router.replace`. Revisit in P2.

## 2. Navigation: evaluating the proposed tabs (D2)

| | Current (built) | Proposed in the PRD prompt |
|---|---|---|
| Tabs | Home · Projects · **Create** (centre) · Social · You | Home · Tools · Create · Projects · Profile |
| Tools | Home grid (8 tools) → "See all" (`/home/recommended-tools`), plus the Create hub | Its own tab |
| Social posting / insights | Tab | Not present |
| Profile | "You" | "Profile" |

**Recommendation: keep the current tabs.**

- Tools already sit one tap away from Home and from Create, which are the two places people go to start something.
- A Tools tab would duplicate Create.
- Social (compose, schedule, auto-post, insights) is a retention feature the competition doesn't bundle, and hiding it costs engagement.
- Changing tabs now would also force re-rendering 50 screens' worth of designs and tests.

A tweak to consider for P2 is renaming "You" to "Profile". It's purely a label change.

```mermaid
flowchart TB
  Root{Signed in?} -- no --> Onb[Onboarding x4] --> Auth[Login / Sign up / OTP / 2FA / Forgot]
  Root -- yes --> Tabs
  subgraph Tabs[Floating tab bar]
    H[Home] --- P[Projects] --- C((Create)) --- S[Social] --- Y[You]
  end
  H --> Tools[All tools] --> ToolX[Tool screen]
  H --> Asst[Clipiro AI modal]
  C --> AC[AutoClip] --> Run[Run / progress] --> Proj[Project detail]
  C --> AIM[AI Media tabs]
  C --> ToolX
  P --> Proj --> Clip[Clip sheet] --> Ed[Editor modal]
  P --> Assets[Assets / Audio / AI]
  S --> Comp[Composer modal] --> Sched[Scheduled]
  S --> Ins[Insights]
  Y --> Sub[Subscription] & Cred[Credits] & Notif[Notifications] & Set[Settings] & Voices[My voices] & Brand[Brand kit]
  Share[[Android share sheet]] -.->|NEW P1| AC
  Push[[Push]] -.->|deep link| Proj & Sched & Ed
```

## 3. Screen inventory

| Section | Screens | Status |
|---|---|---|
| Launch / onboarding | Splash, Welcome, Generate, Create, Grow | Built |
| Auth | Log in, Sign up, OTP, Two-factor, Forgot | Built |
| Home | Home, Tools, Clipiro AI | Built |
| Create | Create hub, AutoClip (+ sheets: source, length, captions, advanced, shortfall), Run, AI Media (image / voiceover / enhance / vocal), Tool (`/create/tool/[tool]`) | Built; **AutoClip advanced sheet needs new fields** |
| Editor | Editor, Media, Captions, Audio, Text, Effects, AI tools, Export | Built; AI clip tools are "Soon" |
| Projects | Projects, Videos/Reels/Shorts, Drafts, Project detail (+ clip sheet), Assets, Audio, AI assets | Built |
| Social | Social home, Composer, Scheduled, Calendar, Insights (content, platform, account analytics: audience, competitors, reports) | Built |
| You | You, Subscription, Credits, Notifications, Settings, My voices, Brand kit, Help & support, Legal | Built |
| **New (this PRD)** | Share-receive (P1), Report sheet (P0), Facecam box picker (P0), Photo Editor (P1), Dub sheet (P1), Auto Edit (P1), Brainstormer (P1), Layout switch per clip (P2), Caption Studio (P2) | To design and build |

## 4. Specifications for key screens

Each spec lists: purpose · entry points · layout · components · actions · data · loading / empty / error states · navigation · acceptance criteria.

### 4.1 Home (exists)

- **Purpose.** Start something fast, see balances, continue recent work.
- **Entry.** Tab; app launch; Back from any root.
- **Layout.**

  ```
  ┌──────────────────────────────┐
  │ Hi, Riya          [🔔 3] [AI]│
  │ Pro · renews 12 Jan          │
  │ ┌─────────┐ ┌──────────────┐ │
  │ │ 342 min │ │ 118 credits  │ │
  │ └─────────┘ └──────────────┘ │
  │ ┌──────── AutoClip ────────┐ │
  │ │ Drop a long video        │ │
  │ │ [Upload] [Assets] [Link] │ │
  │ └──────────────────────────┘ │
  │ Continue  ▸ (render %)       │
  │ [card][card][card] →         │
  │ Tools                 See all│
  │ [ ][ ][ ][ ]                 │
  │ [ ][ ][ ][ ]                 │
  └───(Home Projects ⊕ Social You)┘
  ```

- **Data.** `GET /home` (balances, plan, continue[], jobs[]) and `GET /tools`.
- **States.** Skeleton cards while loading. Empty Continue → "Your projects will show here". Error → inline retry card; balances are hidden, never shown as 0.
- **Acceptance.**
  - Numbers equal the web dashboard for the same account (HOME-001).
  - No price or buy button appears.
  - Tapping a tool without a screen shows the "Coming to the app soon" toast.

### 4.2 AutoClip (exists, with additions)

- **Purpose.** Long video → clips.
- **Entry.** Home card, Create hub, share sheet (new), Assistant card.
- **Layout.** Source card (file name, length, size) → Settings tiles: Length, Clips, Ratio (**+4:5**), Captions, Advanced → sticky bottom bar with "≈ 23 Clip Minutes · you have 342" and **[Generate]** (lime).
- **Advanced sheet.** Smart reframe, preset, zoom strength, **zoom style (new)**, speaker mode, **facecam box (new; shown for gaming and gaming_pip)**, smoothness, tracking speed, remove silences (threshold), remove fillers, **AI B-roll (new, with its price)**, **animated captions (new, plan-gated)**, instructions.
- **Facecam box picker (new).** A full-screen frame from the source video (first frame or 10% in, via `expo-video` thumbnail), with a draggable, resizable rectangle. It stores fractions, as `lib/speaker-modes.ts` expects.
- **States.** Upload progress bar per part. Invalid file → inline reason (type, plan size, plan hours). Shortfall → sheet offering to pay the overflow in credits (neutral wording).
- **Errors.** 402 → shortfall sheet. 403 → plan gate, with no buy CTA. Network → keep the draft and offer Retry.
- **Acceptance.** AUTO-001…013 in the testing doc.

### 4.3 Run / progress (exists)

- **Purpose.** Show the job's stage, and make it clear the person can leave.
- **Layout.** Stage list (Uploading ✓ → Queued → Analysing → Rendering n/N) with "We'll notify you when it's ready" and [Go to Projects].
- **Data.** `GET /jobs/:id` polled on the `poll.ts` interval while the screen is visible.
- **Acceptance.**
  - Leaving and reopening shows the same state.
  - A push opens the project.
  - Failed → reason plus a "Minutes returned" note, with Retry.

### 4.4 Project detail + clip sheet (exists)

- **Layout.** Header (title, source, created) → clip grid (9:16 tiles with score badge, duration) → tap opens the clip sheet: video preview, ★, [Save to gallery], [Share], [Post], [Edit], [Retry] when failed, **[Report] (new)**, and later **[Dub] (P1)** and **[Change layout] (P2)**.
- **States.** Clips still rendering show shimmer tiles with a percentage.
- **Acceptance.**
  - Save writes an MP4 to the gallery (D4 decides whether it goes into an album).
  - Share opens the Android share sheet with the file.

### 4.5 Report sheet (NEW, P0)

```
┌ Report this result ───────────┐
│ ○ Sexual or nudity            │
│ ○ Real person without consent │
│ ○ Hateful or violent          │
│ ○ Copyright                   │
│ ○ Something else              │
│ [ optional note…            ] │
│            [Send report]      │
└───────────────────────────────┘
```

- **Entry.** "⋯ → Report" on every AI asset (Assets, AI assets, tool result, clip sheet) and a long-press on Assistant replies.
- **Data.** `POST /reports` (PROPOSED).
- **Acceptance.**
  - Reachable in ≤2 taps from any AI output, without leaving the app (Play policy).
  - The report appears in `/admin/content/review`.
  - A toast confirms it was sent.

### 4.6 Share-receive (NEW, P1)

- **Entry.** Android share sheet → "Clipiro" for `video/*` or a `text/plain` URL.
- **Behaviour.**
  - Signed out → log in, then continue.
  - A video goes straight to AutoClip with the file as the upload source.
  - A URL is checked against the allowed hosts. If it isn't allowed (or it's YouTube under D3), show a clear message.
- **Acceptance.** Sharing from Gallery, Files and Drive opens AutoClip with the source filled in. Cold start and warm start both work.

### 4.7 Photo Editor (NEW, P1), Brainstormer (NEW, P1), Dub sheet (NEW, P1), Auto Edit (NEW, P1)

All four follow the existing `toolKit.tsx` pattern: input picker (phone or Assets), options, cost line, [Run] (lime), result card with Save / Share / Report.

- **Dub sheet.** Language picker (29), cost "20 credits per minute", Pro gate.
- **Auto Edit.** Pick several videos → template → options. It runs as a job with the same Run screen.

### 4.8 Editor (exists)

Keep the panel-mode editor. Changes:

- wire the three "Soon" clip tools (P1);
- add a 4K export option for Pro+ (P2);
- **never discard fields the phone doesn't understand** (EDIT-008).

## 5. Key user flows

```mermaid
sequenceDiagram
  actor U as User
  participant G as Gallery app
  participant A as Clipiro app
  U->>G: Share video
  G->>A: ACTION_SEND video/*
  A->>A: signed in? (else login → resume)
  A->>A: AutoClip with source = file
  U->>A: Generate
  A-->>U: Run screen → can leave
  Note over A: push when done → Project detail
```

```mermaid
flowchart LR
  R[AI result] --> M[⋯ menu] --> RS[Report sheet] --> P[POST /reports] --> Q[Admin content review]
```

## 6. Motion and feel (revised 2026-12-13)

Requirements: PRD §8.12 (MOTION). Demo: `design/motion/index.html`.

| Token | Value | Used for |
|---|---|---|
| `press` | scale 0.96, 120 ms | Buttons, cards, chips, tab icons |
| `enter` | rise 22 dp + fade, 450 ms ease-out, 60 ms between items, at most 8 items | Sections, rows, cards on first load |
| `pop` | scale from 0.6, spring | Badges, scores, ticks |
| `open` | card to full screen, 430 ms; back 380 ms | Home section to its detail |
| `sheet` | spring up; rows follow 70 ms apart | Bottom sheets |
| `count` | 900 ms ease-out | Numbers, rings, bars |
| `wall` | one full photo set in 34 / 42 / 38 s, linear, endless | Splash, onboarding, sign-in; 22 / 28 / 25 s on Home |

- Skeletons, never spinners on full screens.
- UI sounds and haptics are subtle: a light tick on success only.
- Tab bar hides while scrolling the editor timeline.
- The photo wall draws each column's photos twice and moves by exactly one set, so the loop has no seam.

Performance budget: a screen nobody is touching draws no frames (`adb shell dumpsys gfxinfo com.clipiro.app`); only the photo wall, and work or sound in progress, may loop. No animation runs on the JS thread. Items animate on first load, not while scrolling. FlashList is used everywhere.

## 7. New screen designs (done 2026-12-05)

All 27 new screens and sheets are designed in `design/screens/` (#51–77 in `design/SCREENS.md`), with renders in `design/png/`. They cover:

- **Launch:** AutoClip ratio (4:5), Advanced v2, facecam picker, paste-link unsupported state, Report + Report sent, clip sheet v2, Run with cancel, Run failed, cancel confirm, notification pre-ask.
- **P1:** share-in, dub sheet, editor AI tools running, rename, Auto Edit (2 steps), notification settings v2, inbox, Photo Editor, Brainstormer.
- **P2:** layout switch, Export with 4K, Caption Studio, free utility, What's new.
- **Billing:** Plans (Google Play), used only if D1 = Play Billing.

Play Store graphics are in `design/store/`: a feature graphic and 6 screenshots.

**Approved by you on 2026-12-05.** Build each screen from the existing components, and list any mismatches, per the `docs/mobile/CLAUDE.md` rule.
