# Clipiro Android — Development Roadmap

Date: 2026-12-05.

This roadmap replaces the generic "Phase 0–5" outline in the PRD prompt. That outline assumed a new app. The audit shows Foundation, AutoClip MVP and most core tools are **already built**, so the roadmap starts from device bring-up.

**Effort** is in engineer-weeks (ew) for one developer working with an AI assistant **[A]**. Google review times are calendar days on top of that and can't be controlled.

## Overview

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  title Proposed schedule (from approval)
  section Launch track (P0)
  M0 Device bring-up            :m0, 2026-12-08, 8d
  M1 Web catch-up + compliance  :m1, after m0, 9d
  M2 Store, testing, review     :m2, after m1, 10d
  Production 10% → 100%         :milestone, after m2, 0d
  section After launch
  M3 P1 features                :m3, after m2, 30d
  M4 Billing decision (+ Play Billing if yes) :m4, after m3, 20d
  M5 P2 features                :m5, after m4, 30d
  section You (external, start now)
  Firebase + EAS + OAuth + Sentry :ext1, 2026-12-08, 4d
  YouTube quota + OAuth verification :ext2, 2026-12-08, 30d
```

| Milestone | Scope | Effort | Depends on | Exit criteria |
|---|---|---|---|---|
| **M0 Device bring-up** | First EAS dev and preview builds; run on emulator plus 3 phones; Firebase push, Google sign-in, Sentry live; run the 2 Maestro flows; fix device bugs | **1–1.5 ew** | You: EAS project, Firebase, OAuth clients, Sentry DSN | Preview APK installs; sign-up → AutoClip → push → save clip passes on 3 devices; crash-free on a 2-day dogfood |
| **M1 Web catch-up + compliance** | AutoClip fields (4:5, zoom style, facecam box, AI B-roll, animated captions); editor round-trip safety; AI Report sheet + endpoint; D3 (YouTube links) and D4 (gallery permission) applied; plan/price copy synced; `npm audit` triage | **1.5–2 ew** | M0; decisions D3/D4 | Parity matrix P0 rows ✅; Report reaches admin review; round-trip test green |
| **M2 Store, testing, review** | Store listing, screenshots, feature graphic; Data safety, content rating, AI policy, permissions declarations; internal track (≥5 testers, 7 days); production 10% staged | **1 ew** + review time | M1 | Play approval; crash-free ≥99.5% and ANR <0.47% on internal; P0 acceptance tests pass |
| **M3 P1 features** | Share-to-Clipiro, clip dubbing, editor AI clip tools, Auto Edit, Photo Editor, Brainstormer, new push types, project rename, `client` analytics dimension, job cancel | **5–7 ew** | Launch | Each feature passes its acceptance tests on device; no regression in crash-free rate |
| **M4 Billing** | Day-30 review of "out of balance" rates → D1. If yes: Play Billing (subscriptions + consumables), RTDN webhook, India alternative billing, cross-store entitlement sync | **0 ew** (stay read-only) **or 3–4 ew** | Launch data; Play merchant account; Play Console products | Test purchases, renewals, refunds, cancels via license testers; no duplicate grants in a 1,000-event replay |
| **M5 P2** | Per-clip layout switch and re-render, Caption Studio, 4K export, free utilities (server), voice cloning (D7), upload foreground service, App Links for password reset, feature announcements | **5–6 ew** | M3 | Per-feature acceptance |

**Time to Play production: about 3.5–4.5 ew of work plus 1–3 weeks of Google review and testing**, so roughly 5–7 calendar weeks from approval if the external setup starts now.

## Detail per milestone

### M0: Device bring-up

**Tasks:** REL-T1…T4, QA-T1.

**Risks:**

- Native build failures: Nitro Google sign-in, Gradle on Windows. Mitigation: use EAS cloud builds, not local Gradle.
- Emulator RAM. The Pixel_7 AVD has 2.5 GB and Expo Go was killed often in October. Mitigation: use a dev client build and real phones.

**Tests:** Maestro `signup-autoclip-download.yaml` and `edit-export.yaml` (with `RUN_AUTOCLIP` / `RUN_EXPORT` on a funded test account); TalkBack pass; 1.3× font pass; cold-start timing.

**Done when:** QA.md §6 is completed and signed off.

### M1: Web catch-up and compliance

**Tasks:** AUTO-T1, AUTO-T2, EDIT-T1, SEC-T3, POL-T1, POL-T2, COPY-T1, DEP-T1.

**Risks:** The editor round-trip may need a "preserve unknown fields" change in `packages/shared/src/editor`, which affects the web too. Mitigation: shared tests on both sides.

**Tests:** shared schema tests; mobile jest; web vitest for `jobs` and `reports`; a manual web ↔ phone document round-trip on 3 real projects.

### M2: Store and release

**Tasks:** REL-T5…T9.

**Risks:**

- `READ_MEDIA_VIDEO` declaration (avoided if D4 = B).
- AI policy questions from review.
- The reviewer needs access to premium features: provide a test account with balance. Play's August 2026 guidance says reviewers must not be blocked by paywalls.

### M3: P1 features

The order follows D5: Share-to-Clipiro → Dubbing → Editor AI clip tools → Auto Edit → Photo Editor → Brainstormer → pushes. Each feature is its own PR, following the existing "plan → approve → build → check → stop" workflow (`docs/mobile/CLAUDE.md`).

### M4: Billing

- If built, the server stays authoritative.
- Grants are idempotent on `purchaseToken`.
- A person can't hold both a Razorpay and a Play subscription: the second checkout is blocked with "You already have Pro through the web".

## What is NOT being redone

- Auth, Home, Projects, Assets, AutoClip core, editor core, the 8 AI tools, Social, Assistant, read-only billing, notifications, analytics, the release config (`eas.json`), the accessibility and state audits, the CI mobile job.
- The 87 mobile API routes and the wrap-the-web-route pattern.
- The design system and the 50 designed screens.
