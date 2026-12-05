# YouTube: OAuth verification and quota

Checked in Google Cloud project **SaaS video** (`gen-lang-client-0196476492`) on 2026-12-06.

## Update 2026-12-06 (later): D9 = A, drop Drive

- **Code (branch `fix/youtube-drop-drive-scope`):** `drive.readonly` removed from `lib/social/google.ts`; `include_granted_scopes` removed so reconnects don't carry it over; new test `lib/social/google.test.ts`; upload cap default 6 → **90** (`lib/social/publish.ts`); docs updated. Nothing used the Drive scope: Drive sources already come in through shared-link import.
- **Data Access (saved in Cloud):** sensitive `youtube.readonly`, `youtube.upload`; non-sensitive `yt-analytics.readonly`, `userinfo.email`, `userinfo.profile`, `openid`; **restricted: none**. The scope justification (850/1000 characters) is saved. The demo video link is empty.
- **Branding:** a previous automatic check flagged *"home page https://clipiro.com is unresponsive"*. Search Console shows clipiro.com verified with 92 pages indexed, so the real Google can reach it. Hostinger's CDN returns 403 only to *fake* Googlebot requests, so it was most likely a one-off. The current logo is a wide wordmark squashed to a square.
- **Your remaining steps, in order:**
  1. Branding → **Change logo** → upload `design/store/png/oauth-logo-120.png` (square icon, 120×120) → **Save**.
  2. Branding → **View issues → "I have fixed the issues" → Proceed** (re-requests the branding check).
  3. Record the demo video (script below). Google says it must include **every OAuth client in the project**, so also show "Continue with Google" in the Android app (debug or EAS build). Upload it as Unlisted and paste the link in **Data Access → Demo video → Save**.
  4. **Verification Center → Submit for verification.**
- **Deploy the code PR before recording**, so the consent screen in the video shows only the three YouTube scopes.

## Where things stood before the decision

| Item | State |
|---|---|
| Consent screen | In production, External |
| Branding | ✅ Home page, privacy policy and terms filled in and saved 2026-12-06; authorised domain `clipiro.com` was already there. **Logo not uploaded.** "Verify branding" is now available |
| Data Access page | **Empty.** The scopes are only requested by the code (`lib/social/google.ts`), not declared here. Verification needs them declared |
| Unverified sensitive-scope user cap | **2 of 100 used, lifetime, can't be reset** |
| YouTube Data API quota | **Video uploads per day: 100** (a separate quota from the 10,000 query units). Queries today: 6 of 10,000 |

## Finding 1: no quota request is needed (yet)

The project already allows **100 uploads a day**. The server caps the whole app at **6** (`DEFAULT_DAILY_UPLOADS` in `lib/social/publish.ts`), based on the old ~1,600-unit upload cost.

**Fix:** raise the default to about 90, keeping a margin for retries. It's a one-line PR. You can also set `SOCIAL_YOUTUBE_DAILY_UPLOADS=90` on Hostinger without any code change. Only file the Audit and Quota Extension form once real usage approaches 100 a day.

## Finding 2: verification is blocked by the Drive scope (decision needed)

The YouTube connect requests four scopes:

| Scope | Google's class | Used for |
|---|---|---|
| `youtube.readonly` | Sensitive | Channel, uploads, public stats (Social Tracker) |
| `yt-analytics.readonly` | Sensitive | Watch time (Social Tracker) |
| `youtube.upload` | Sensitive | Posting clips (web + app Composer) |
| `drive.readonly` | **Restricted** | Importing a source video from the person's Google Drive |

Sensitive scopes need the normal review: a demo video and justifications, usually a few weeks, free. **Restricted** scopes also need a yearly third-party security assessment (CASA), which takes weeks and usually costs money. The code comment calls `drive.readonly` "sensitive", but Google lists it as restricted.

**Decision D9: what to do about Drive import**

| Option | What it means | Verification |
|---|---|---|
| **A. Drop `drive.readonly` (recommended)** | Remove it from `SCOPES`. Drive videos still work through AutoClip's **link import**: Drive is an allowed host, so a shared link works without any Google permission. The in-app "browse my Drive" import goes away | Sensitive-only review, no CASA |
| B. Switch to Google Picker + `drive.file` | The person picks a file in Google's own picker, and the app only gets that file. `drive.file` is non-sensitive. A bigger code change (Picker on web; on Android, a Drive file picker) | Sensitive-only review |
| C. Keep `drive.readonly` | No code change | CASA security assessment every year |

Pick A now and B later if people miss browsing Drive. The code change for A is small: remove one scope and its import path, and tell connected users Drive import now uses links.

## What only you can do

1. **Record the demo video** (script below) and upload it to YouTube as **Unlisted**. It has to show your real Google account going through the consent screen, which Claude can't do.
2. **Logo:** upload a 120×120 PNG of the Clipiro icon in Branding. Claude can make the file; uploading it means Google reviews the branding.
3. **Search Console:** clipiro.com must be verified under the same Google account that owns the Cloud project. Check https://search.google.com/search-console.
4. **Submit** in Verification Center, and answer Google's follow-up emails.

## What Claude can do once you've chosen D9

1. The D9 code change, plus the upload-cap fix, as a PR.
2. In Data Access, declare the 3 YouTube scopes and paste the justifications below.
3. Make the 120×120 logo file.
4. Fill the verification form up to the final **Submit**, which stays yours.

## Scope justifications (paste into Data Access)

**youtube.upload**
> Clipiro is a video editing app that turns long videos into short clips. Creators can publish a clip they made in Clipiro to the YouTube channel they connected, either immediately or at a time they schedule. We use youtube.upload only to upload the specific video the user selected, with the title, description and privacy setting the user entered, to the user's own connected channel. Nothing is uploaded without an explicit action by the user, and users can disconnect at any time from Social Tracker.

**youtube.readonly**
> Clipiro's Social Tracker shows creators how their channel and recent uploads are performing. We read the connected channel's basic details, its list of uploads and their public statistics (views, likes, comments) to display them in the user's private dashboard. We don't modify or share this data, and it is deleted when the user disconnects or deletes their account.

**yt-analytics.readonly**
> Clipiro's Social Tracker shows creators per-video watch time and audience insights for their own connected channel, so they can see which clips perform best. We read YouTube Analytics reports for the connected channel only and show them in the user's private dashboard. The data is never shared or sold, and is deleted when the user disconnects.

## Demo video script (2–4 minutes, unlisted)

Google needs to see the OAuth flow and every scope in use. Record the screen in a browser with the **address bar visible**:

1. **(0:00)** Open https://clipiro.com and sign in to Clipiro. Say or caption: "Clipiro turns long videos into short clips."
2. **(0:20)** Go to **Social Tracker → Connect YouTube**. Show the Google consent screen. Pause so the **app name "Clipiro"**, the **OAuth client** and the **list of permissions** are readable.
3. **(0:45)** Allow. Back in Clipiro, show the channel overview, the uploads list with stats (**youtube.readonly**) and the watch-time chart (**yt-analytics.readonly**).
4. **(1:30)** Open a project with clips → pick a clip → **Post** → Composer: title, caption, privacy **Unlisted** → Post now (**youtube.upload**).
5. **(2:15)** Open YouTube Studio in a new tab and show the uploaded video.
6. **(2:40)** Back in Clipiro, show **Disconnect** in Social Tracker.
7. Optional: the same Composer flow in the Android app.

Upload it as **Unlisted** and paste the link in the verification form.

## Sources

- [YouTube: quota and compliance audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits)
- [YouTube: audit and quota extension form](https://support.google.com/youtube/contact/yt_api_form)
