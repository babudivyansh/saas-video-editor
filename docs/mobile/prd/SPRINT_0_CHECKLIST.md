# Sprint 0 checklist (7–11 Dec 2026)

Sprint 0 is setup that needs **your** accounts. Claude can't create accounts, sign in for you, or approve consoles. Do the steps in order (step 1 takes Google the longest) and tell Claude when each one is done.

**Full click-by-click guide: [SPRINT_0_SETUP_GUIDE.md](SPRINT_0_SETUP_GUIDE.md).** This page is the short version, with the exact values to type. The older reference is `docs/mobile/RELEASE.md` §1.

| Value | Use it where |
|---|---|
| Package name | `com.clipiro.app` |
| App name | Clipiro |
| Debug SHA-1 (for local `expo run:android` builds only) | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` |
| Web OAuth client ID | The same value as the web's `GOOGLE_CLIENT_ID` (also in `apps/mobile/.env.local`) |

---

## Status

| Step | State |
|---|---|
| 2. Expo | ✅ 2026-12-06: logged in as `clipiroai`; project **@clipiro/clipiro** created (ID `11e2feb3-e37f-449e-85ec-61926ee122e6`, in `app.json`); Android keystore generated on EAS; first development build started |
| 2b. First build | ✅ 2026-12-06: development APK built on EAS (build `baa11fd7`), the first native build ever |
| 3. Firebase | ✅ 2026-12-06 (you): `GOOGLE_SERVICES_JSON` on preview + production; FCM V1 key uploaded (confirm with a test push on the preview build) |
| 4. Sentry | ✅ 2026-12-06: project `clipiro/clipiro-android` (already existed); `EXPO_PUBLIC_SENTRY_DSN` on preview + production; `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` on all three environments. **Still to do (you):** a Sentry auth token for readable stack traces. Add `SENTRY_AUTH_TOKEN` (Secret), `SENTRY_ORG=clipiro`, `SENTRY_PROJECT=clipiro-android`. Add the org/project only together with the token, or the build's source-map upload fails. **Until then, `SENTRY_DISABLE_AUTO_UPLOAD=true` is set on EAS (preview + production)**, because without a token the release build failed at the Sentry upload step (build 3308bf73). Delete that variable when you add the token |
| Device test | ✅ 2026-12-06 (you, on your phone): Google sign-in, email login, push notification, share all work. **Save to gallery** said "Saved" but nothing appeared: expo-media-library files albums under `Pictures/`, which galleries keep out of the main timeline. Fixed in `apps/mobile/src/features/projects/clipFiles.ts` (plain insert into `DCIM/`, no album, no permission on Android 10+), confirmed on the emulator and on your phone via an EAS Update (preview channel). The app no longer reads the gallery, so `READ_MEDIA_VIDEO` (decision D4) can be dropped in the next native build |
| Preview build fixes | 2026-12-06: (1) "Runtime version mismatch": the Firebase secret file sits outside the project on EAS, so the fingerprint differed. Fixed by `apps/mobile/fingerprint.config.js` (ignores `../../../eas-environment-secrets/**`; checked locally). (2) Sentry upload without a token: disabled as above |
| 5. Android sign-in clients | ✅ Debug client `Clipiro Android (debug)` created 2026-12-06 in Google Cloud project **SaaS video** (`gen-lang-client-0196476492`, the one holding the web client `clipiro`). Consent screen: In production, External. ✅ EAS client `Clipiro Android (EAS)` created 2026-12-06 with the EAS keystore SHA-1 `68:0F:70:09:3A:9E:F7:2A:9C:16:2F:59:DF:04:3D:4D:FD:79:61:F1`. Play-signing client in Sprint 3 |
| ⚠️ Found | The OAuth **user cap for unverified sensitive scopes** (YouTube upload) is **2 of 100 used**, and Google says it can never be reset. Until `youtube.upload` is verified (part 6), only 98 more people can ever connect YouTube. Submit verification soon |
| 6. YouTube | 🟡 2026-12-06: branding links saved. **Quota is fine: 100 uploads/day already** (the server cap of 6 should go up). Verification is blocked on **D9** (the `drive.readonly` scope is restricted), then on your demo video. See [YOUTUBE_VERIFICATION.md](YOUTUBE_VERIFICATION.md) |
| 1 | Waiting on you |

## 1. Google Play Console account (start today)

1. Go to play.google.com/console and sign up as an **Organisation** ($25 one-time). You'll need a D-U-N-S number for Clipiro and organisation verification.
2. If you already have an account, check its type: Settings → Developer account → Account details.
   - **Organisation:** no closed-testing rule.
   - **Personal account created after Nov 2023:** Google requires a closed test with 12 testers for 14 days before production, which adds about 2 weeks to the plan.

**Tell Claude:** the account type, and whether verification is done or pending.

## 2. Expo (EAS)

1. Make an Expo account at expo.dev and create an organisation for Clipiro (recommended).
2. In a terminal, run these two commands (the login asks for your password, so only you can do it):

```powershell
cd apps/mobile
```

```powershell
npx eas-cli@latest login
```

**Tell Claude:** "logged in to EAS". Claude then runs `eas init`, which creates the Expo project and writes `extra.eas.projectId` into `app.json`, and commits it.

## 3. Firebase (push notifications)

1. Go to console.firebase.google.com → Add project → "Clipiro". Analytics can stay off.
2. Add app → Android → package `com.clipiro.app`. Download **`google-services.json`**.
3. Upload it to EAS: expo.dev → your project → Environment variables → add **`GOOGLE_SERVICES_JSON`**, type **Secret file**, environments preview + production. Don't commit the file: it's now gitignored.
4. Firebase → Project settings → Service accounts → **Generate new private key** (a JSON file). Then run this and choose Android → production → Push notifications → upload that key (FCM V1):

```powershell
npx eas-cli@latest credentials
```

**Tell Claude:** "Firebase done".

## 4. Sentry (crash reports)

1. In your Sentry organisation: Projects → Create → **React Native** → name `clipiro-android`.
2. Copy the **DSN**. Create an auth token (Settings → Auth Tokens) with the `project:releases` scope.
3. On expo.dev → Environment variables (preview + production):

| Name | Type | Value |
|---|---|---|
| `EXPO_PUBLIC_SENTRY_DSN` | Plain text | the DSN |
| `SENTRY_ORG` | Plain text | your Sentry org slug |
| `SENTRY_PROJECT` | Plain text | `clipiro-android` |
| `SENTRY_AUTH_TOKEN` | **Secret** | the token |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Plain text | the web OAuth client ID |

**Tell Claude:** "Sentry done".

## 5. Google sign-in (Android OAuth client)

Do this in the Google Cloud project that owns the web OAuth client: APIs & Services → Credentials → Create credentials → OAuth client ID → **Android**.

| Client | Package | SHA-1 | When |
|---|---|---|---|
| Debug | `com.clipiro.app` | `5E:8F:16:…:F6:25` (above) | Now |
| EAS builds | `com.clipiro.app` | From `eas credentials` after `eas init` (Claude will give it to you) | After step 2 |
| Play app signing | `com.clipiro.app` | Play Console → App integrity, after the first upload | Sprint 3 |

No server change is needed. The server accepts tokens whose audience is the web client ID; `GOOGLE_ANDROID_CLIENT_ID` is optional.

**Tell Claude:** "Android OAuth client created".

## 6. YouTube (start now, because Google takes weeks)

1. Google Cloud → APIs & Services → **OAuth consent screen** → submit for verification with the `youtube.upload` scope. Use the privacy policy https://clipiro.com/privacy (it already describes posting) and a short screen recording of the Composer posting a Short.
2. **YouTube API quota increase:** fill in the YouTube API Services audit and quota extension form. Ask for enough for your expected uploads a day; the default is about 6 uploads a day for the whole app.

**Tell Claude:** "YouTube submitted".

---

## What Claude does as each step lands

| After | Claude |
|---|---|
| 2 | `eas init`, commit the project ID, start the first **development** build |
| 2 + 5 | Read the EAS keystore SHA-1 for your second OAuth client |
| 3 + 4 | Start a **preview** build (prod API) to test push and crash reports |
| All | Sprint 1: install on emulator and phones, run the Maestro flows, device QA |
