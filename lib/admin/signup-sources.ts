// Where signups came from, for Admin → Dashboard → Acquisition.
//
// Every signup since 2026-11-19 carries User.signupReferrer (referring host at
// first visit, "direct" when none) and User.signupLandingPath; a UTM-tagged
// visit also carries User.signupSource ("source/medium/campaign"). Until this
// card the only ways to read them were one user's Journey tab, the Users CSV
// and the daily digest email — nothing answered "which channel brings people
// who actually run AutoClip and pay?".

export interface SignupSourceRow {
  /** UTM source when the visit was tagged, else the referring host. */
  source: string;
  signups: number;
  /** Of those, how many started at least one AutoClip run of their own. */
  ranAutoClip: number;
  /** Of those, how many have a captured, non-refunded purchase. */
  paid: number;
}

export interface RawSignupSource {
  utm: string | null;
  referrer: string | null;
  landing: string | null;
  ran: boolean;
  paid: boolean;
}

/** Hosts that are the same channel under another name. */
const HOST_ALIASES: Record<string, string> = {
  "l.instagram.com": "instagram.com",
  "m.instagram.com": "instagram.com",
  "lm.facebook.com": "facebook.com",
  "l.facebook.com": "facebook.com",
  "m.facebook.com": "facebook.com",
  "m.youtube.com": "youtube.com",
  "t.co": "x.com",
  "twitter.com": "x.com",
  "com.google.android.gm": "gmail",
  "android-app": "android app",
};

const OWN_HOSTS = new Set(["clipiro.com", "localhost"]);

/** The channel a signup is credited to. */
export function sourceOf(r: Pick<RawSignupSource, "utm" | "referrer">): string {
  const utm = r.utm?.split("/")[0]?.trim();
  if (utm) return `utm: ${utm}`;
  const ref = r.referrer?.trim().toLowerCase();
  if (!ref) return "not recorded";
  // Before PR #572, navigation inside the site behind Hostinger's proxy was
  // recorded as a referral from clipiro.com: that is a direct visit.
  if (OWN_HOSTS.has(ref)) return "direct";
  if (/^(www\.)?google\./.test(ref)) return "google";
  if (/^(www\.)?bing\./.test(ref)) return "bing";
  return HOST_ALIASES[ref] ?? ref;
}

/** Groups by `key`, biggest first; anything past `limit` is folded into "other". */
function group(rows: RawSignupSource[], key: (r: RawSignupSource) => string, limit: number): SignupSourceRow[] {
  const by = new Map<string, SignupSourceRow>();
  for (const r of rows) {
    const k = key(r);
    const row = by.get(k) ?? { source: k, signups: 0, ranAutoClip: 0, paid: 0 };
    row.signups += 1;
    if (r.ran) row.ranAutoClip += 1;
    if (r.paid) row.paid += 1;
    by.set(k, row);
  }
  const sorted = [...by.values()].sort((a, b) => b.signups - a.signups || a.source.localeCompare(b.source));
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit - 1).reduce(
    (acc, r) => ({ ...acc, signups: acc.signups + r.signups, ranAutoClip: acc.ranAutoClip + r.ranAutoClip, paid: acc.paid + r.paid }),
    { source: "other", signups: 0, ranAutoClip: 0, paid: 0 },
  );
  return [...sorted.slice(0, limit - 1), rest];
}

/** Asset requests were recorded as landing pages before PR #572. */
function landingOf(r: RawSignupSource): string {
  const p = r.landing?.trim();
  if (!p) return "not recorded";
  return /\.[a-z0-9]{2,5}$/i.test(p) && !/\.html?$/i.test(p) ? "/ (asset)" : p;
}

export function summariseSignupSources(rows: RawSignupSource[], limit = 10): { bySource: SignupSourceRow[]; byLanding: SignupSourceRow[] } {
  return {
    bySource: group(rows, sourceOf, limit),
    byLanding: group(rows, landingOf, limit),
  };
}
