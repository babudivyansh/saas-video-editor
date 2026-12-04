"use client";

// Phase 4: post or schedule the finished edit to connected accounts, through
// Social Tracker (POST /api/auto-edit/post). Pre-filled with the AI's caption
// and hashtags. YouTube publishes by itself; Instagram and Facebook land in
// Social → Posts as "your turn" (Meta doesn't let apps post there yet).

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/app/components/ui/Button";
import { useOpenPlans } from "@/app/components/billing/BillingOverlayContext";

interface Account {
  id: string;
  provider: string;
  username: string | null;
  displayName: string | null;
  status: string;
}

const POSTABLE = new Set(["youtube", "instagram", "facebook"]);
const PROVIDER: Record<string, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" };

export function PostPanel({ projectId, token, title, postCopy, onBlocked }: {
  projectId: string;
  token: string;
  title: string;
  postCopy: { caption: string; hashtags: string[] } | null | undefined;
  /** Coming soon for this user: show the popup instead of posting. */
  onBlocked?: () => boolean;
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [caption, setCaption] = useState(postCopy?.caption ?? "");
  const [tags, setTags] = useState((postCopy?.hashtags ?? []).join(" "));
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Social Tracker is a paid feature: Free accounts get 402 from it.
  const [needsPlan, setNeedsPlan] = useState(false);
  const openPlans = useOpenPlans();

  useEffect(() => {
    void fetch("/api/social/accounts", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        if (r.status === 402) setNeedsPlan(true);
        return r.ok ? r.json() : null;
      })
      .then((b: { data?: { accounts?: Account[] } } | null) => {
        const list = (b?.data?.accounts ?? []).filter((a) => POSTABLE.has(a.provider));
        setAccounts(list);
        setChosen(list.filter((a) => a.status === "active").slice(0, 1).map((a) => a.id));
      })
      .catch(() => setAccounts([]));
  }, [token]);

  async function submit() {
    if (onBlocked?.()) return;
    setBusy(true); setError(null); setDone(null);
    try {
      const hashtags = tags.split(/[\s,]+/).map((t) => t.replace(/^#*/, "")).filter(Boolean).map((t) => `#${t}`).slice(0, 30);
      const r = await fetch("/api/auto-edit/post", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          projectId, accountIds: chosen, title: title.slice(0, 100) || undefined, caption, hashtags,
          when: when === "now" ? "now" : new Date(at).toISOString(),
        }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setError(typeof b.error === "string" ? b.error : "Couldn't post this video."); return; }
      const picked = (accounts ?? []).filter((a) => chosen.includes(a.id));
      const auto = picked.filter((a) => a.provider === "youtube").map((a) => PROVIDER[a.provider]);
      const yours = picked.filter((a) => a.provider !== "youtube").map((a) => PROVIDER[a.provider]);
      setDone([
        auto.length ? (when === "now" ? `Uploading to ${auto.join(", ")}.` : `Scheduled for ${auto.join(", ")}.`) : "",
        yours.length ? `${yours.join(" and ")}: it's in Social → Posts for you to post${when === "now" ? " now" : " when it's time"}.` : "",
      ].filter(Boolean).join(" "));
    } finally {
      setBusy(false);
    }
  }

  if (accounts === null) return null;
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] border border-line bg-panel p-4">
      <p className="text-sm font-semibold text-fg">Post it</p>
      {needsPlan ? (
        <p className="text-sm text-fg-muted">
          Posting and scheduling from Clipiro come with Social Tracker on paid plans.{" "}
          <button type="button" onClick={() => openPlans()} className="font-semibold text-emerald-bright underline-offset-2 hover:underline">See plans</button>
        </p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-fg-muted">
          Connect YouTube, Instagram or Facebook to post from here.{" "}
          <Link href="/dashboard/social" className="font-semibold text-emerald-bright underline-offset-2 hover:underline">Connect an account</Link>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) => {
              const on = chosen.includes(a.id);
              const stale = a.status !== "active";
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={on}
                  disabled={stale}
                  title={stale ? "Reconnect this account in Social first" : undefined}
                  onClick={() => setChosen((c) => (on ? c.filter((x) => x !== a.id) : [...c, a.id]))}
                  className={`min-h-[36px] rounded-full border px-3 text-sm font-semibold transition-colors disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-emerald-bright ${on ? "border-emerald-bright/55 bg-tint-emerald text-fg" : "border-line-strong text-fg-muted hover:text-fg"}`}
                >
                  {PROVIDER[a.provider]} · {a.displayName || a.username || "account"}
                </button>
              );
            })}
          </div>
          <label htmlFor="ae-post-caption" className="sr-only">Caption</label>
          <textarea
            id="ae-post-caption"
            value={caption}
            maxLength={2200}
            rows={2}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption"
            className="w-full resize-y rounded-xl border border-line-strong bg-surface-2 px-3.5 py-2 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
          />
          <label htmlFor="ae-post-tags" className="sr-only">Hashtags</label>
          <input
            id="ae-post-tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="#hashtags"
            className="h-10 w-full rounded-xl border border-line-strong bg-surface-2 px-3.5 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-sm text-fg"><input type="radio" name="ae-when" checked={when === "now"} onChange={() => setWhen("now")} className="accent-emerald-bright" /> Now</label>
            <label className="flex items-center gap-1.5 text-sm text-fg"><input type="radio" name="ae-when" checked={when === "later"} onChange={() => setWhen("later")} className="accent-emerald-bright" /> Schedule</label>
            {when === "later" && (
              <input
                type="datetime-local"
                aria-label="Post time"
                value={at}
                onChange={(e) => setAt(e.target.value)}
                className="h-9 rounded-lg border border-line-strong bg-surface-2 px-2 text-sm text-fg outline-none focus-visible:border-emerald-bright"
              />
            )}
            <Button type="button" size="sm" disabled={busy || chosen.length === 0 || (when === "later" && !at)} onClick={() => void submit()}>
              {busy ? "Posting…" : when === "now" ? "Post" : "Schedule"}
            </Button>
          </div>
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          {done && <p className="text-sm text-emerald-bright">{done}</p>}
        </>
      )}
    </div>
  );
}
