"use client";

// Clipiro AI on the Analytics page: how much it's used, what it costs, and
// what goes wrong. Numbers only (lib/admin/assistant-usage.ts). Who can use it
// is set in Operations → Flags & maintenance.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/app/components/ui/Card";
import type { AssistantUsage } from "@/lib/admin/assistant-usage";

const RANGES = [7, 30, 90] as const;
const usd = (n: number, digits = 2) => `$${n.toFixed(digits)}`;
const CLIENT: Record<string, string> = { web: "Web", android: "Android app" };

export function AssistantPanel({ token }: { token: string | null }) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const { data, isError, refetch } = useQuery({
    queryKey: ["admin-assistant-usage", days],
    queryFn: async () => {
      const res = await fetch(`/api/admin/assistant/usage?days=${days}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error("Failed to load");
      return (await res.json()) as AssistantUsage;
    },
    enabled: !!token,
  });
  const t = data?.totals;
  const most = Math.max(1, ...(data?.perDay.map((d) => d.replies) ?? []));

  return (
    <Card shadow padding="lg" className="mb-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-fg">Clipiro AI</h2>
          <p className="text-xs text-fg-subtle">
            Replies, cost and failures. What people write is never shown here. <Link href="/admin/ops?tab=flags" className="underline hover:text-fg">Change who can use it</Link>
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Range">
          {RANGES.map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${days === d ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg"}`}>
              {d} days
            </button>
          ))}
        </div>
      </div>

      {isError && <button type="button" onClick={() => void refetch()} className="text-sm text-error underline">Couldn’t load this. Try again.</button>}
      {!data && !isError && <div className="h-40 animate-pulse rounded-xl bg-surface-3" />}
      {data && t && (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Replies", t.replies.toLocaleString("en-US")],
              ["People", t.people.toLocaleString("en-US")],
              ["Cost", usd(t.costUsd)],
              ["Cost per reply", usd(t.costPerReplyUsd, 4)],
              ["Failed", t.failed.toLocaleString("en-US")],
              ["Stopped", t.stopped.toLocaleString("en-US")],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-fg-subtle">{label}</dt>
                <dd className="text-xl font-bold tabular-nums text-fg">{value}</dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-fg-subtle">Open reports</dt>
              <dd className="text-xl font-bold tabular-nums"><Link href="/admin/content/review" className={t.openReports ? "text-warning underline" : "text-fg"}>{t.openReports}</Link></dd>
            </div>
          </dl>

          {t.replies === 0 ? (
            <p className="py-4 text-center text-sm text-fg-muted">No replies in this range.</p>
          ) : (
            <>
              <div>
                <p className="mb-2 text-xs font-semibold text-fg-muted">Replies per day</p>
                <ol className="flex h-24 items-end gap-px">
                  {data.perDay.map((d) => (
                    <li key={d.date} title={`${d.date}: ${d.replies} replies, ${d.people} people, ${usd(d.costUsd, 3)}`} className="flex h-full flex-1 items-end">
                      <span className="sr-only">{`${d.date}: ${d.replies} replies, ${d.people} people, ${usd(d.costUsd, 3)}`}</span>
                      <span aria-hidden="true" className="w-full rounded-t-sm bg-primary/70" style={{ height: `${d.replies ? Math.max(3, (d.replies / most) * 100) : 0}%` }} />
                    </li>
                  ))}
                </ol>
                <p className="mt-1 flex justify-between text-[11px] text-fg-subtle"><span>{data.perDay[0]?.date}</span><span>{data.perDay.at(-1)?.date}</span></p>
              </div>
              <div className="grid gap-6 sm:grid-cols-2">
                <Rows title="Where" rows={data.byClient.map((c) => [CLIENT[c.client] ?? c.client, `${c.replies.toLocaleString("en-US")} · ${usd(c.costUsd)}`])} />
                <Rows title="Tools used" rows={data.tools.map((x) => [x.name, x.calls.toLocaleString("en-US")])} />
              </div>
              {data.actions.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="mb-1.5 text-left text-xs font-semibold text-fg-muted">Changes it made or asked to make</caption>
                    <thead>
                      <tr className="text-right text-[11px] uppercase tracking-wide text-fg-subtle">
                        <th scope="col" className="pb-1.5 text-left font-semibold">Action</th>
                        {["Asked", "Done", "Undone", "Cancelled", "Expired", "Failed"].map((h) => <th key={h} scope="col" className="pb-1.5 pl-3 font-semibold">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {data.actions.map((a) => (
                        <tr key={a.name} className="text-right tabular-nums text-fg-muted">
                          <th scope="row" className="py-1.5 text-left font-normal text-fg">{a.name}</th>
                          {[a.total, a.done, a.undone, a.cancelled, a.expired, a.failed].map((v, i) => <td key={i} className="py-1.5 pl-3">{v.toLocaleString("en-US")}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function Rows({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-fg-muted">{title}</p>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-1.5"><dt className="truncate text-fg">{k}</dt><dd className="tabular-nums text-fg-muted">{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}
