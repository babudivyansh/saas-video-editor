"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/app/components/ui/Button";
import { clientAuthToken } from "@/lib/client-session";
import { SOURCE_HOSTS_LABEL } from "@clipiro/shared/sources";
import { useAuth } from "@/app/components/AuthContext";
import { sourceDurationError, sourceRefusal } from "@/lib/autoclip-source";
import { trackRefusal } from "@/app/components/billing/trackFunnel";

// Paste-a-link import, as an alternative to uploading.
//
// The source a creator wants clipped is almost always already online, so
// requiring them to download a 2GB file and re-upload it is the most common
// reason to bounce at the first screen.
//
// Probes before importing so an over-length or private video is rejected in a
// second, rather than after a multi-minute download.

export interface UrlImportFieldProps {
  onImported: (info: { url: string; title: string; durationSec: number }) => void;
  disabled?: boolean;
  /** Pre-fills the field and probes it once on mount (the Home launch box). */
  initialUrl?: string;
}

interface Probe { title: string; durationSec: number; isLive: boolean }

function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m ${sec % 60}s`;
}

export function UrlImportField({ onImported, disabled, initialUrl }: UrlImportFieldProps) {
  const [url, setUrl] = useState(initialUrl ?? "");
  const [probe, setProbe] = useState<Probe | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tier = useAuth().user?.tier;

  const authHeaders = (): Record<string, string> => {
    const token = clientAuthToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  async function check() {
    if (!url.trim()) return;
    setChecking(true);
    setError(null);
    setProbe(null);
    try {
      // Probing is project-independent — the route's GET reads only the url
      // query param — so this runs before any project exists. The actual
      // import happens later, once the user commits and a project is created.
      const res = await fetch(`/api/projects/pending/import-url?url=${encodeURIComponent(url.trim())}`, {
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't read that link");
      if (data.isLive) throw new Error("That stream is still live. Import it once the broadcast has ended and the VOD is up.");
      // Same length rules as an upload, checked before the download rather
      // than after it: a Twitch clip is always under AutoClip's 1-minute
      // minimum, and an over-plan stream would only fail once imported.
      const lengthError = sourceDurationError(data.durationSec || null, tier);
      if (lengthError) {
        trackRefusal("link", sourceRefusal(null, data.durationSec, tier), data.durationSec);
        throw new Error(lengthError);
      }
      setProbe(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that link");
    } finally {
      setChecking(false);
    }
  }

  // Probe a handed-in link straight away, so arriving from Home lands on the
  // video's title and length rather than an unchecked text box.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (!initialUrl || autoChecked.current) return;
    autoChecked.current = true;
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [initialUrl]);

  function useThis() {
    if (!probe) return;
    setImporting(true);
    onImported({ url: url.trim(), title: probe.title, durationSec: probe.durationSec });
  }

  return (
    <div className="rounded-xl border border-card-border bg-panel p-4 space-y-3">
      <div>
        <p className="text-sm font-semibold text-ink">Or paste a link</p>
        <p className="text-xs text-ink-soft mt-0.5">{SOURCE_HOSTS_LABEL}.</p>
      </div>

      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => { setUrl(e.target.value); setProbe(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") void check(); }}
          placeholder="https://twitch.tv/videos/… or youtube.com/watch?v=…"
          disabled={disabled || importing}
          className="flex-1 min-w-0 rounded-lg border border-card-border px-3 py-2 text-sm"
        />
        <Button size="sm" onClick={() => void check()} disabled={disabled || checking || importing || !url.trim()}>
          {checking ? "Checking…" : "Check"}
        </Button>
      </div>

      {probe && (
        <div className="rounded-lg border border-card-border bg-tint-blue/40 p-3 space-y-2">
          <p className="text-xs font-semibold text-ink truncate">{probe.title}</p>
          <p className="text-[11px] text-ink-soft">{fmtDuration(probe.durationSec)}</p>
          <Button size="sm" onClick={useThis} disabled={importing} className="w-full">
            {importing ? "Selected" : "Use this video"}
          </Button>
        </div>
      )}

      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}
