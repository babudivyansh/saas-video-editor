# Sprint 0: full setup guide

Last checked: 2026-12-06. Console menus move around, so if a label below doesn't match exactly, look for the nearest equivalent. The values you type are what matter. When you finish a part, send Claude the line in its **"Tell Claude"** box.

**Never paste passwords, private keys or tokens into the chat.** Wherever a secret is involved, this guide has you put it straight into Expo or the server yourself.

## Values you'll type more than once

| What | Value |
|---|---|
| App name | `Clipiro` |
| Package name (application ID) | `com.clipiro.app` (it can never change after the first Play upload) |
| Debug SHA-1, for local `expo run:android` builds | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` |
| Website | `https://clipiro.com` |
| Privacy policy | `https://clipiro.com/privacy` |
| Account deletion page | `https://clipiro.com/delete-account` |
| Web OAuth client ID | Same as the web's `GOOGLE_CLIENT_ID` (also in `apps/mobile/.env.local`) |

## Order and time

| # | Part | Your time | Waiting on others |
|---|---|---|---|
| 1 | Google Play Console account | 30–45 min | D-U-N-S up to 30 days; verification days |
| 2 | Expo (EAS) | 10 min | — |
| 3 | Firebase (push) | 20 min | — |
| 4 | Sentry (crash reports) | 15 min | — |
| 5 | Google Cloud: Android sign-in | 15 min | — |
| 6 | YouTube: OAuth verification + quota | 45–60 min | Weeks |

Start parts **1** and **6** first, because Google is slow on both. Parts 2–5 can be done in one sitting.

---

## Part 1: Google Play Console developer account

You need: a D-U-N-S number for your business, a Google account dedicated to Clipiro (recommended, not your personal Gmail), a card for the US$25 one-time fee, the business phone number, and access to clipiro.com's Google Search Console.

### 1A. Check whether you already have an account

1. Open https://play.google.com/console and sign in.
2. If a developer account opens, go to **Settings → Developer account → Account details** and read **Account type**.
   - **Organisation** → skip to 1D.
   - **Personal** → read the note in 1E.

### 1B. Get a D-U-N-S number (free, can take up to 30 days)

1. Go to Dun & Bradstreet's D-U-N-S lookup page (search "D-U-N-S lookup Dun & Bradstreet").
2. Search for your registered business name. If it exists, note the 9-digit number.
3. If it doesn't exist, request one using the **free** option. Ignore third-party sites that charge a fee.
4. The legal name and address on the D-U-N-S record **must exactly match** what you'll enter in your Google payments profile in 1C. A mismatch gives you 28 days to fix it, after which Google removes the account.

### 1C. Create the organisation account

1. At https://play.google.com/console, choose **Create developer account → An organisation or business**.
2. Developer name: `Clipiro`. Shown on Play; can differ from the legal name.
3. Enter the D-U-N-S number. You have limited attempts, so copy it carefully. Then confirm the business details Google shows.
4. Create or choose the **payments profile**: legal name and address exactly as on the D-U-N-S record.
5. Contact details: a public developer email (e.g. support@clipiro.com), a public phone, website `https://clipiro.com`.
6. **Website verification:** Play asks you to link clipiro.com via Google Search Console. Use the same Google account. If clipiro.com isn't in Search Console yet, add it there first (DNS TXT record on your domain, or the HTML-tag method).
7. **Phone verification:** enter the number in international format (`+91…`) and type the 6-digit code.
8. Pay the US$25.
9. Complete **identity verification** when asked (government ID of the account owner).

### 1D. After approval

1. **Settings → Developer account → Account details:** make sure everything shows as verified.
2. Optional now, needed in Sprint 3: **Home → Create app** → name `Clipiro`, default language English (United States), App, Free, accept the declarations. Don't upload anything yet.

### 1E. If your account is Personal

Personal accounts created after November 2023 must run a **closed test with at least 12 testers for 14 days** before production. Either switch to (or create) an organisation account, or plan an extra 2 weeks around Sprint 3–4.

> **Tell Claude:** "Play account: organisation/personal, verified/pending (D-U-N-S: have it / requested)"

---

## Part 2: Expo (EAS)

### 2A. Account and organisation

1. Go to https://expo.dev/signup and create an account. Use the Clipiro Google account if you like.
2. Top-left account menu → **Create organisation** → name `clipiro`. Builds then belong to the business, not to a personal username. The free plan is enough; paid plans only make builds faster.

### 2B. Log in from the terminal

Run each command in PowerShell:

```powershell
cd "C:\Users\III S I\Desktop\Saas\apps\mobile"
```

```powershell
npx eas-cli@latest login
```

Type your Expo email and password when asked. Then check it worked:

```powershell
npx eas-cli@latest whoami
```

It should print your username.

> **Tell Claude:** "Logged in to EAS (org: clipiro)"
>
> Claude then runs `eas init`, which creates the project under your organisation and writes its ID to `app.json`, commits that, and gives you the **EAS keystore SHA-1** for Part 5.

---

## Part 3: Firebase (push notifications)

Expo sends pushes through Google's Firebase Cloud Messaging (FCM), so the app needs a Firebase project.

### 3A. Create the project

1. Open https://console.firebase.google.com → **Create a project**.
2. Name: `Clipiro`. If Firebase offers to use the **existing Google Cloud project** that already has your web OAuth client, you can pick it; a new project is fine too.
3. Google Analytics: **off** (not needed).

### 3B. Register the Android app

1. Project overview → **Add app → Android**.
2. Android package name: `com.clipiro.app`. App nickname: `Clipiro Android`. Debug SHA-1: you can leave it empty (it isn't needed for push).
3. **Register app → Download google-services.json.** Save it somewhere outside the repo, e.g. `Downloads`.
4. Skip the remaining "add SDK" steps. Expo handles them.

### 3C. Give the file to EAS (secret file)

1. https://expo.dev → your `clipiro` org → project **clipiro** (it exists after Claude runs `eas init`) → **Environment variables** → **Add variable**.
2. Fill in:
   - Name: `GOOGLE_SERVICES_JSON`
   - Type: **File**. Upload `google-services.json`.
   - Visibility: **Secret**
   - Environments: tick **preview** and **production** (development too, if you want push in dev builds).
3. Save. The app config already reads this variable (`app.config.js`). The file is gitignored, so never commit it.

### 3D. FCM V1 key for Expo's push service

1. Firebase console → gear icon → **Project settings → Service accounts** tab (not "Cloud Messaging").
2. **Generate new private key → Generate key.** A JSON file downloads. Treat it like a password.
3. Upload it to Expo, using either method:
   - **Dashboard:** expo.dev → project → **Credentials** → Android → `com.clipiro.app` → **FCM V1 service account key → Add a service account key** → upload the JSON.
   - **Terminal:** run the command below and choose **Android → production → Google Service Account → Manage your Google Service Account Key for Push Notifications (FCM V1) → Upload a new service account key**, then pick the file.

```powershell
npx eas-cli@latest credentials
```

4. Delete the downloaded key file from your computer afterwards. It's stored in Expo now.

> **Tell Claude:** "Firebase done (google-services.json + FCM V1 key uploaded)"

---

## Part 4: Sentry (crash reports)

1. Open https://sentry.io and use the same organisation as the web app.
2. **Projects → Create project →** platform **React Native** → alert setting "Alert me on every new issue" → name `clipiro-android` → Create.
3. Copy the **DSN** shown on the setup page (`https://…@….ingest.sentry.io/…`). Skip the SDK install steps; it's already in the app.
4. **Settings → Developer settings → Organisation tokens** (or **Auth tokens**) → **Create new token** with the **project:releases** scope (plus org:read if offered). Copy it once.
5. On expo.dev → project → **Environment variables**, add these, each for **preview** and **production**:

| Name | Type | Visibility | Value |
|---|---|---|---|
| `EXPO_PUBLIC_SENTRY_DSN` | String | Plain text | the DSN |
| `SENTRY_ORG` | String | Plain text | your Sentry org slug (from the Sentry URL) |
| `SENTRY_PROJECT` | String | Plain text | `clipiro-android` |
| `SENTRY_AUTH_TOKEN` | String | **Secret** | the token |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | String | Plain text | the web OAuth client ID |

The DSN and the Google web client ID are public by design: they end up inside the app. The auth token is not.

> **Tell Claude:** "Sentry done"

---

## Part 5: Google Cloud: Android sign-in clients

"Continue with Google" on Android only works when Google knows the app's package name and signing fingerprint (SHA-1). You create one Android client per signing key. No server change is needed, because the server already accepts tokens issued for your web client ID (`app/api/mobile/v1/auth/google/route.ts`).

### 5A. Open the right project

1. Open https://console.cloud.google.com and pick the project that holds the **web** OAuth client (the one whose ID is `GOOGLE_CLIENT_ID` on the server).
2. Menu → **Google Auth Platform** (older UI: APIs & Services → OAuth consent screen).
3. Check **Branding**: app name Clipiro, support email, logo, home page `https://clipiro.com`, privacy policy `https://clipiro.com/privacy`, terms `https://clipiro.com/terms`, authorised domain `clipiro.com`.
4. Check **Audience**: publishing status should be **In production**, not Testing. In Testing, only listed test users can sign in.

### 5B. Create the Android clients

**Google Auth Platform → Clients → Create client → Application type: Android.**

| Client name | Package name | SHA-1 | When |
|---|---|---|---|
| `Clipiro Android (debug)` | `com.clipiro.app` | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` | Now |
| `Clipiro Android (EAS)` | `com.clipiro.app` | `68:0F:70:09:3A:9E:F7:2A:9C:16:2F:59:DF:04:3D:4D:FD:79:61:F1` (✅ created 2026-12-06) | After Part 2 |
| `Clipiro Android (Play signing)` | `com.clipiro.app` | Play Console → Test and release → **App integrity → App signing key certificate** | Sprint 3, after the first upload |

Leave "custom URI scheme" off. Don't paste the Android client IDs anywhere: the app uses the web client ID, and the Android clients only have to exist.

> **Tell Claude:** "Debug Android client created" (and later "EAS client created")

---

## Part 6: YouTube: OAuth verification and quota

The app and the web post Shorts with the `youtube.upload` scope. Google shows new users an **"unverified app"** warning until the scope is verified, and the API has a daily quota.

### 6A. OAuth verification for `youtube.upload`

This is the **same Google Cloud project as Part 5**: the Social Tracker's YouTube connect uses the same `GOOGLE_CLIENT_ID` (`lib/social/google.ts`).

1. **Google Auth Platform → Branding:** everything as in 5A. Your domain must be verified in Search Console under the same Google account (it will be after Part 1).
2. **Data access → Add or remove scopes:** confirm `https://www.googleapis.com/auth/youtube.upload` plus any read scopes the Social Tracker uses.
3. For each sensitive scope, write a justification, e.g.:
   > Clipiro lets creators publish the short clips they made in Clipiro to their own YouTube channel, immediately or on a schedule they choose. We use youtube.upload only to upload a video the user selected, to the channel the user connected, with the title, description and privacy setting the user chose. We never upload without an explicit user action.
4. **Demo video**, an unlisted YouTube link of 2–4 minutes. Show:
   - the browser address bar on clipiro.com;
   - Social Tracker → **Connect YouTube**, the Google consent screen with the app name and the `youtube.upload` permission;
   - picking a clip → Composer → title, caption, privacy → Post or Schedule;
   - the video arriving on the channel;
   - how to disconnect.
5. **Verification centre → Submit for verification.** Answer the follow-up emails from Google promptly. They often ask for small fixes, such as a homepage link to the privacy policy.

### 6B. Quota (Audit and Quota Extension form)

Default quota is **10,000 units a day per project**.

> **Note found while writing this guide:** Google's YouTube API release notes say a video upload now costs about **100 units** (it used to be about 1,600). If that applies to your project, the default quota allows roughly 100 uploads a day, not ~6. The server's `SOCIAL_YOUTUBE_DAILY_UPLOADS` default of 6 was set from the old cost. Check Cloud console → APIs & Services → YouTube Data API v3 → **Quotas** after a test upload before changing it. Claude can raise the default once you confirm.

If you still need more:

1. Open the **YouTube API Services – Audit and Quota Extension Form** (support.google.com/youtube/contact/yt_api_form).
2. Business details: Clipiro, website, contact email, Cloud project number.
3. API client: describe the Social Tracker + Android Composer upload feature (reuse the justification above). Expected uploads per day: a realistic number, e.g. 300.
4. Because the posting UI needs a login, give a **demo account** (create a fresh test user with a paid plan; never your own) and attach a screencast under 10 MB, or link the unlisted demo video.
5. Submit. A YouTube API team member emails you; reply within their deadline.

> **Tell Claude:** "YouTube verification submitted" and "Quota form submitted / not needed (cost is 100 units)"

---

## Part 7 (optional now, needed before launch): server settings

On Hostinger, in the production environment variables (Claude can't touch production):

| Variable | Set it when |
|---|---|
| `EXPO_ACCESS_TOKEN` | Only if you turn on "Enhanced push security" for the Expo project (expo.dev → project → Settings). Create the token under expo.dev → Account settings → Access tokens |
| `GOOGLE_ANDROID_CLIENT_ID` | Optional; the server already accepts the web client ID |
| `SOCIAL_YOUTUBE_DAILY_UPLOADS` | After 6B, set it to what your quota really allows |

---

## What happens next

| You've told Claude | Claude does |
|---|---|
| Logged in to EAS | `eas init`, commits the project ID, reads the EAS SHA-1 for Part 5, starts the first **development** build |
| Firebase + Sentry done | Starts a **preview** build (talks to clipiro.com) and tests a push and a crash report with you |
| Android clients created | Tests Google sign-in on the build |
| All of the above | Sprint 1: install on the emulator and your phones, run the Maestro flows, device QA |

## Sources

- [Play Console: information needed to create a developer account](https://support.google.com/googleplay/android-developer/answer/13628312)
- [Play Console: verifying organisation accounts (PDF)](https://play.google.com/console/about/static/pdf/Verifying_your_Play_Console_developer_account_for_organizations.pdf)
- [Expo: manage environment variables](https://docs.expo.dev/eas/environment-variables/manage/)
- [Expo: FCM credentials](https://docs.expo.dev/push-notifications/fcm-credentials/)
- [YouTube: quota and compliance audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits)
- [YouTube: audit and quota extension form](https://support.google.com/youtube/contact/yt_api_form)
