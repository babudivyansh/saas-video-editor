"use client";

// Phase 4: the Agency bulk queue's progress view (?batch=<id>). Each edit of
// the batch with its own status; a finished one opens its normal result page.

import { useEffect, useState } from "react";
import Link from "next/link";
import { styleLook } from "./styleLooks";
import { StyleThumb } from "./autopilot/StyleThumb";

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
  const total = items?.length ?? 0;
  return (
    <section className="mt-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="h-2.5 min-w-[200px] flex-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} aria-label="Videos ready">
          <div className="h-full rounded-full bg-emerald-bright transition-[width] duration-700" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
        {items && <p className="text-sm font-semibold text-fg">{done} of {total} ready</p>}
      </div>
      {error && <p role="alert" className="text-sm text-warning">{error}</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
        {(items ?? []).map((i) => {
          const ready = i.status === "completed", failed = i.status === "failed", busy = !ready && !failed;
          const look = styleLook(i.templateId ?? "auto");
          return (
            <li key={i.projectId} className={`flex items-center gap-3 rounded-[20px] border bg-panel p-2.5 ${ready ? "border-emerald-bright/40" : failed ? "border-error/40" : "border-line"}`}>
              <span className="relative shrink-0">
                <StyleThumb look={look} className={`w-[64px] ${ready ? "" : "opacity-50"}`} />
                {busy && (
                  <svg viewBox="0 0 40 40" className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 -rotate-90" role="progressbar" aria-valuenow={i.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${i.title} progress`}>
                    <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="4" className="text-line-strong" />
                    <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" className="text-emerald-bright transition-[stroke-dasharray] duration-700" strokeDasharray={`${(Math.max(4, i.progress) / 100) * 100.5} 101`} />
                  </svg>
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="truncate text-sm font-semibold text-fg">{i.title}</p>
                <p className="text-xs text-fg-subtle">{i.templateId ? look.label : "Let AI choose"}</p>
                {failed ? (
                  <p className="text-xs text-error">{i.failureReason ?? "This one didn't finish. You weren't charged."}</p>
                ) : ready ? (
                  <Link href={`/dashboard/auto-edit?project=${encodeURIComponent(i.projectId)}`} className="self-start rounded-full bg-emerald-bright px-3 py-1 text-xs font-bold text-canvas">Open</Link>
                ) : (
                  <span className="self-start rounded-full bg-tint-emerald px-2.5 py-0.5 text-xs font-semibold text-emerald-bright">{i.status === "queued" ? "Queued" : `Editing ${i.progress}%`}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
