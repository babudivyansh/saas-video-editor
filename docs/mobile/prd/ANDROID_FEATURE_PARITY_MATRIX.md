# Clipiro — Web vs Android Feature Parity Matrix

Date: 2026-12-05. Prices come from `lib/tool-costs.ts` **[V]**. The live price shown in the app is whatever `GET /api/mobile/v1/tools` returns (`ToolConfig` overrides). The figures below are reference values, not the source of truth.

Legend:

- ✅ Built (not yet tested on a device)
- 🟡 Partial or behind the web
- ❌ Missing
- ⛔ Deliberately excluded
- 🔧 Built but blocked by setup

## 1. Platform features

| Feature | Web | Android | Gap / note | Target |
|---|---|---|---|---|
| Email sign-up / login / OTP | ✅ | ✅ | — | P0 |
| Google sign-in | ✅ | 🔧 | Needs an Android OAuth client | P0 |
| 2FA (TOTP) | ✅ | ✅ | — | P1 |
| Password reset | ✅ | 🟡 | The app sends the email; the reset finishes on the web | P2 (App Links) |
| Account deletion | ✅ | ✅ | Public `/delete-account` is live | P0 |
| Dashboard / Home | ✅ | ✅ | No feature announcements in the app | P2 |
| Notifications inbox | ✅ | ✅ | — | P0 |
| Push notifications | — | 🔧 | Firebase / EAS not configured | P0 |
| Settings, language, email preferences | ✅ | ✅ | — | P0 |
| Brand kit | ✅ | 🟡 | 2 rows "Coming soon" | P1 |
| Referral / creator partner programme | ✅ | ❌ | Web only | P3 |
| Reviews prompt | ✅ | ❌ | Use the Play in-app review API instead | P2 |
| Light / dark theme | Dark only | Dark only | Matches by design | — |
| Admin panel | ✅ | ⛔ | Web only by design | — |
| Public API keys | ✅ | ⛔ | Web only | — |

## 2. Create and edit

| Feature | Web | Android | Gap / note | Target |
|---|---|---|---|---|
| AutoClip: upload | ✅ | ✅ | Resumes on return; no foreground service | P0 |
| AutoClip: from Assets | ✅ | ✅ | — | P0 |
| AutoClip: link import (YouTube, Twitch, Vimeo, Loom, Drive, Dropbox) | ✅ | ✅ | YouTube is a Play risk: decision D3 | P0 |
| AutoClip: share-to-Clipiro (Android share sheet) | — | ❌ | No `SEND` intent filter | P1 |
| AutoClip: 9:16 / 16:9 / 1:1 | ✅ | ✅ | — | P0 |
| AutoClip: **4:5** | ✅ (`AUTOCLIP_ASPECTS`) | ❌ | The shared schema rejects 4:5 | P0 |
| AutoClip: speaker modes (7) | ✅ | ✅ | — | P0 |
| AutoClip: **facecam box** (gaming layouts) | ✅ | ❌ | — | P0 |
| AutoClip: **zoom style** | ✅ | ❌ | — | P0 |
| AutoClip: **AI B-roll** (`aiVideoBroll`) | ✅ | ❌ | — | P0 |
| AutoClip: **animated captions** switch | ✅ | ❌ | — | P0 |
| AutoClip: silence / filler removal, instructions | ✅ | ✅ | — | P0 |
| AutoClip: per-clip retry | ✅ | ✅ | — | P1 |
| AutoClip: per-clip re-render / reframe edit | ✅ (clip edit panel, PR #447) | ❌ | — | P2 |
| AutoClip: review step for B-roll | ✅ | ❌ | Only matters once AI B-roll is in the app | P1 |
| Clip dubbing (29 languages, Pro) | ✅ | ❌ | `ClipDub`; price 20 credits/min | P1 |
| Clip collections | ✅ | ❌ | — | P3 |
| Auto Edit (raw footage → edit) | ✅ (`/api/auto-edit`) | ❌ | — | P1 |
| Editor: open / save / undo / autosave | ✅ | ✅ | Round-trip test owed (EDIT-008) | P0 |
| Editor: trim, split, text, captions, audio, effects, media, voiceover | ✅ | ✅ | Phone preview is approximate | P1 |
| Editor: keyframes, colour wheels, scopes, pin-to-object, XML/EDL | ✅ | ⛔ | Web only by design. Must be **preserved** on phone saves | — |
| Editor AI: AI text operations, translate captions | ✅ | ✅ | — | P1 |
| Editor AI: dub, remove subtitles, voice changer (clip tools) | ✅ (`/api/editor/ai/*`) | ❌ ("Soon") | — | P1 |
| Editor AI: reframe, B-roll, upscale, enhance colour, image, video BG removal | ✅ | ❌ | — | P2 |
| Export 1080p30 | ✅ | ✅ | — | P1 |
| Export 4K (Pro+, ≤5 min) | ✅ | ❌ | — | P2 |
| Export range, VTT/TXT | ✅ | ❌ | — | P3 |
| Caption template catalogue (150) | ✅ | ✅ | From `@clipiro/shared` | P0 |
| Caption Studio (custom templates) | ✅ | ❌ | `UserCaptionTemplate` | P2 |

## 3. AI tools (one row per tool)

"Credits" are reference prices from `lib/tool-costs.ts`. Every tool:

- charges on the server and refunds on failure;
- saves its result to Assets (since Phase 10: `lib/tool-results.ts`);
- reports progress through `GET /jobs/:id`;
- shows an error toast with a retry, a 402 shortfall sheet for low balance, and a 403 plan gate for Pro tools.

| Tool | Web | Android | Inputs | Output | Credits (ref.) | Plan | Models / provider (from cost table) | Notes / gaps |
|---|---|---|---|---|---|---|---|---|
| AI Image Generator | ✅ | ✅ | Prompt, model, ratio; prompt enhance (free) | PNG/JPG → Assets | from the cheapest model | — | fal / Gemini image models | Add **Report** (TOOL-002) |
| AI Voiceover | ✅ | ✅ | Script, voice (222), language | MP3 → Assets | 1 / 250 chars × voice rate | — | ElevenLabs | Report |
| Speech Enhancer | ✅ | ✅ | Audio/video ≤90 s, phone or Assets | Audio → Assets | 8 / min | — | ElevenLabs voice isolation | — |
| Vocal Remover | ✅ | ✅ | Audio ≤5 min | Vocals + instrumental | 1 / 30 s | — | fal Demucs | — |
| Voice Changer | ✅ | ✅ | Audio ≤90 s, target voice | Audio | 8 / min | — | ElevenLabs speech-to-speech | Report; consent copy |
| Background Remover | ✅ | ✅ | Image | PNG | 1 | — | fal rembg | — |
| Face Swap | ✅ | ✅ | Face image + target image + **consent** each run | Image | 2 | Pro | fal face-swap | Report; consent exists (`ToolScreen.tsx:67`) |
| Subtitle Remover | ✅ | ✅ | Video, mode (bottom / region / anywhere) | Video | from 4 (by length/mode) | Pro | Florence-2 OCR + ffmpeg / PiAPI | — |
| AI Photo Editor | ✅ | ❌ | Image + instruction, model | Image | from `PHOTO_EDIT_STARTING_CREDIT_COST` | — | Gemini 2.5 Flash Image, fal edit models | P1 |
| AI Brainstormer | ✅ | ❌ ("Soon") | Niche / topic | Ideas (text) | 0 (fair-use cap) | — | Gemini text | P1 |
| AI Dubbing (clip) | ✅ | ❌ | Clip, language | Dubbed clip | 20 / min | Pro | ElevenLabs dubbing | P1 |
| Voice cloning | ✅ (switch) | ✅ (off) | Sample from Assets | Voice | — | — | ElevenLabs IVC | D7 |
| AI Assistant (Gemini) | — | ✅ | Chat | Text + cards | 20/day free, 200/day paid | — | Gemini 2.5 Flash | App only; needs Report |
| AI Video Generator | ⛔ removed | ⛔ | — | — | — | — | — | Removed 2026-09-27 |
| AI Creator | ⛔ doesn't exist | ⛔ | — | — | — | — | — | Not in the repo |

**Consent and misuse controls (required for all generative tools):**

- face swap and voice changer confirm permission on every run;
- uploads go through Rekognition moderation (`lib/asset-moderation.ts`);
- outputs can be reported from the app into `/admin/content/review` (new: TOOL-002);
- prompts that the provider blocks are logged as signals, following Play's August 2026 guidance on generative AI safety.

## 4. Free utilities

| Tool | Web | Android | Where it should run | Reason | Target |
|---|---|---|---|---|---|
| Cut & Crop | ✅ (1 credit free plan; free on paid ≤30/day) | ✅ (→ editor) | Server render | Same as the editor | ✅ |
| Video Compressor | ✅ free | ❌ | **Server** (`/api/tools/video-compressor`) | On-device ffmpeg ≈ +20–40 MB to the app [A], heat and battery on budget phones | P2 |
| MP3 Converter | ✅ free | ❌ | Server | Same | P2 |
| Audio Balancer | ✅ free | ❌ | Server | Same | P2 |
| YouTube Downloader | ✅ free | ⛔ | — | Play policy / YouTube ToS | Never |
| Instagram Downloader | ✅ free | ⛔ | — | Same | Never |

**Server-processed free tools still cost bandwidth.** A phone uploading a 500 MB file just to compress it is a poor experience. If usage shows demand, reconsider an on-device compressor (Media3 Transformer through a small native module) in P3.

## 5. Social

| Feature | Web | Android | Note | Target |
|---|---|---|---|---|
| Connect YouTube / IG / FB | ✅ | ✅ | `clipiro://social` redirect | P1 |
| Overview / analytics / audience / competitors / reports / share links | ✅ | ✅ | — | P2 |
| Composer: clip or Asset → YouTube auto-post; IG/FB "your turn" | ✅ | ✅ | Quota is 100 uploads/day (server cap 90) | P1 |
| Scheduled list, calendar | ✅ | ✅ | — | P1 |

## 6. Billing

| Feature | Web | Android | Note |
|---|---|---|---|
| Plans, prices, checkout (Razorpay) | ✅ | ⛔ (read-only, D1) | No prices or buy buttons in the app |
| Credit / minute packs | ✅ | ⛔ | Same |
| Balances + usage history | ✅ | ✅ | — |
| Cancel / resume, invoices, PDF | ✅ | ✅ | — |
| GST invoices | ✅ | ✅ (PDF via the web route) | — |
| Play Billing | — | ❌ | P2 if D1 changes |
