"use client";

// Phase 4: the Agency bulk queue's progress view (?batch=<id>). Each edit of
// the batch with its own status; a finished one opens its normal result page.

import { useEffect, useState } from "react";
import Link from "next/link";
import { styleLook } from "./styleLooks";

interface Item {
  projectId: string;
  title: string;
  status: string;
  progress: number;
  failureReason: string | null;
  templateId: string | null;
}

export function BatchView({ batchId, token }: { batchId: string; token: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const working = !items || items.some((i) => i.status === "processing" || i.status === "queued");
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`/api/auto-edit/bulk?batch=${encodeURIComponent(batchId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
        .then(async (r) => {
          if (!alive) return;
          if (!r.ok) { setError(r.status === 404 ? "This batch wasn't found." : "Couldn't load this batch. Retrying…"); return; }
          const b = (await r.json()) as { items: Item[] };
          if (alive) { setError(null); setItems(b.items); }
        })
        .catch(() => { if (alive) setError("Couldn't load this batch. Retrying…"); });
    void load();
    const id = working ? setInterval(() => { void load(); }, 3000) : undefined;
    return () => { alive = false; if (id) clearInterval(id); };
  }, [batchId, token, working]);

  const done = items?.filter((i) => i.status === "completed").length ?? 0;
  return (
    <section className="mt-6 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold text-fg">Bulk edit</h2>
        {items && <p className="text-sm text-fg-muted">{done} of {items.length} ready</p>}
      </div>
      {error && <p role="alert" className="text-sm text-warning">{error}</p>}
      <ul className="flex flex-col gap-2">
        {(items ?? []).map((i) => (
          <li key={i.projectId} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel p-3.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-fg">{i.title}</p>
              <p className="text-xs text-fg-subtle">{i.templateId ? styleLook(i.templateId).label : "Let AI choose"}</p>
              {i.status === "processing" && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={i.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${i.title} progress`}>
                  <div className="h-full rounded-full bg-emerald-bright transition-[width] duration-700" style={{ width: `${Math.max(4, i.progress)}%` }} />
                </div>
              )}
              {i.status === "failed" && <p className="mt-1 text-xs text-error">{i.failureReason ?? "This one didn't finish. You weren't charged."}</p>}
            </div>
            <span className={`text-xs font-semibold ${i.status === "completed" ? "text-emerald-bright" : i.status === "failed" ? "text-error" : "text-fg-muted"}`}>
              {i.status === "completed" ? "Ready" : i.status === "failed" ? "Failed" : `${i.progress}%`}
            </span>
            {i.status === "completed" && (
              <Link href={`/dashboard/auto-edit?project=${encodeURIComponent(i.projectId)}`} className="text-sm font-semibold text-emerald-bright underline-offset-2 hover:underline">
                Open
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
