// Where AutoClip can import a source video from by link. Its own entry point
// (@clipiro/shared/sources) so a web client component can read the label
// without pulling in the zod schemas and API client behind the package root.
//
// Server-side this is the SSRF allowlist for lib/url-import.ts: https only,
// exact host match, no subdomain wildcards.

export const SOURCE_HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "music.youtube.com",
  "vimeo.com",
  "player.vimeo.com",
  "drive.google.com",
  "docs.google.com",
  "dropbox.com",
  "www.dropbox.com",
  "loom.com",
  "www.loom.com",
  // Twitch past broadcasts, highlights and clips. A live channel probes as
  // is_live and is refused with its own message (lib/url-import.ts).
  "twitch.tv",
  "www.twitch.tv",
  "m.twitch.tv",
  "clips.twitch.tv",
] as const;

/** The supported sources, as one phrase for error and helper copy. */
export const SOURCE_HOSTS_LABEL = "YouTube, Twitch, Vimeo, Loom, Google Drive or Dropbox";

export function isAllowedSourceUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && (SOURCE_HOSTS as readonly string[]).includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}


// ── The Android app (decision D3) ────────────────────────────────────────────
// The Play build doesn't take YouTube links: importing from YouTube in a Play
// app is a policy risk. The web is unchanged. The server sends the app its
// list (`linkHosts` on /me) so this can change without an app release; the
// app falls back to APP_SOURCE_HOSTS when an older server sends none.

export const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "music.youtube.com"] as const;

export const APP_SOURCE_HOSTS: readonly string[] = SOURCE_HOSTS.filter((h) => !(YOUTUBE_HOSTS as readonly string[]).includes(h));

/** The app's supported sources, as one phrase for helper copy. */
export const APP_SOURCE_HOSTS_LABEL = "Twitch, Vimeo, Loom, Google Drive or Dropbox";

export const YOUTUBE_NOT_IN_APP_MESSAGE = "YouTube links aren't supported in the app yet. Upload the file instead.";

function hostOf(raw: string): string | null {
  try {
    return new URL(raw.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isYouTubeUrl(raw: string): boolean {
  const host = hostOf(raw);
  return host != null && (YOUTUBE_HOSTS as readonly string[]).includes(host);
}

/**
 * Why the app can't use this link, or null. `hosts` is the server's list
 * (`linkHosts`); a link must also pass the full SSRF allowlist.
 */
export function appLinkProblem(raw: string, hosts: readonly string[] = APP_SOURCE_HOSTS): string | null {
  if (!raw.trim()) return "Paste a link";
  const host = hostOf(raw);
  const allowed = isAllowedSourceUrl(raw) && host != null && hosts.includes(host);
  if (allowed) return null;
  if (isYouTubeUrl(raw)) return YOUTUBE_NOT_IN_APP_MESSAGE;
  return `Use a ${APP_SOURCE_HOSTS_LABEL} link`;
}
