"use client";

// Video Studio's controls and 30-day figures (/api/admin/video-studio): who can
// open it, the daily provider spending limit, and what each model made and cost.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { useToast } from "@/app/components/ui/Toast";
import { ErrorCard } from "../dashboard/ui";
import type { VideoStudioConfig } from "@/lib/video-studio/rollout";
import type { ModelReport } from "@/lib/video-studio/report";
import type { StudioUsage } from "@/lib/video-studio/usage";
import type { RolloutStage } from "@/lib/video-studio/stages";

const STAGES: [RolloutStage, string][] = [["off", "Off"], ["admins", "Admins only"], ["pro", "Pro and Agency"], ["all", "Everyone"]];
const usd = (n: number) => `$${n.toFixed(2)}`;
const KEY = ["admin-video-studio"];

export function VideoStudioCard({ headers }: { headers: () => Record<string, string> }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [cap, setCap] = useState<string | null>(null);
  const { data, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const res = await fetch("/api/admin/video-studio", { headers: headers() });
      if (!res.ok) throw new Error("Failed to load Video Studio");
      return (await res.json()) as { config: VideoStudioConfig; spentUsd: number; days: number; report: ModelReport[]; usage: StudioUsage; now: number };
    },
  });
  const save = useMutation({
    mutationFn: async (patch: { stage?: RolloutStage; dailyCapUsd?: number; resume?: true }) => {
      const res = await fetch("/api/admin/video-studio", { method: "PATCH", headers: headers(), body: JSON.stringify(patch) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).issues?.[0]?.message ?? "Update failed");
    },
    onSuccess: () => { setCap(null); void queryClient.invalidateQueries({ queryKey: KEY }); showToast("Saved", "success"); },
    onError: (e: Error) => showToast(e.message, "error"),
  });

  if (isError) return <ErrorCard onRetry={refetch} />;
  if (!data) return null;
  const { config, spentUsd, report, usage } = data;
  const capValue = Number(cap);

  return (
    <Card shadow padding="none">
      <div className="flex flex-col gap-4 px-6 pb-4 pt-5">
        <div>
          <h2 className="text-base font-bold text-fg">Video Studio</h2>
          <p className="text-xs text-fg-subtle">Changes apply at once. Turning it off stops new clips; running ones still finish.</p>
        </div>
        {config.pausedUntil && Date.parse(config.pausedUntil) > data.now && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm text-fg">
            <span>Paused until {new Date(config.pausedUntil).toLocaleTimeString()}: the fal balance ran out.</span>
            <Button variant="secondary" size="sm" onClick={() => save.mutate({ resume: true })} loading={save.isPending}>Resume now</Button>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-6">
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-fg-subtle">Who can use it</legend>
            <div className="flex flex-wrap gap-1.5">
              {STAGES.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={config.stage === id} disabled={save.isPending} onClick={() => { if (config.stage !== id) save.mutate({ stage: id }); }}
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${config.stage === id ? "border-primary/60 bg-primary/10 text-fg" : "border-line text-fg-muted hover:text-fg"}`}>{label}</button>
              ))}
            </div>
          </fieldset>
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (cap !== null && Number.isFinite(capValue) && capValue >= 0) save.mutate({ dailyCapUsd: capValue }); }}>
            <div>
              <label htmlFor="vs-cap" className="mb-1.5 block text-xs font-semibold text-fg-subtle">Daily fal limit (USD)</label>
              <input id="vs-cap" type="number" min={0} max={5000} step="any" value={cap ?? config.dailyCapUsd} onChange={(e) => setCap(e.target.value)} className="w-28 rounded-lg border border-line px-3 py-2 text-sm" />
            </div>
            <Button type="submit" variant="secondary" size="sm" disabled={cap === null || cap === ""} loading={save.isPending}>Save</Button>
          </form>
          <p className="text-sm text-fg-muted">{usd(spentUsd)} used today (UTC)</p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Video Studio clips by model, last {data.days} days</caption>
          <thead>
            <tr className="bg-surface-2 text-left text-xs font-semibold uppercase tracking-wide text-fg-muted">
              <th className="px-6 py-3">Last {data.days} days</th>
              {["Clips", "Failed", "Withheld", "Cancelled", "Credits kept", "Refunded", "fal cost", "Margin"].map((h) => <th key={h} className="px-4 py-3 text-right">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {report.map((r) => (
              <tr key={r.modelId}>
                <td className="px-6 py-3 font-semibold text-fg">{r.name}</td>
                {[r.made, r.failed, r.withheld, r.cancelled, r.creditsKept, r.creditsRefunded, usd(r.costUsd)].map((v, i) => <td key={i} className="px-4 py-3 text-right tabular-nums text-fg-muted">{v}</td>)}
                <td className={`px-4 py-3 text-right font-semibold tabular-nums ${r.margin !== null && r.margin < 3 ? "text-warning" : "text-fg"}`}>{r.margin === null ? "—" : `${r.margin}×`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t border-line px-6 py-4 text-sm">
        {([["People who opened it", usage.opened], ["Made a clip", usage.makers], ["Stopped by credits or plan", usage.hitPaywall], ["Paid within a day of that", usage.paidAfter], ...usage.counts.slice(0, 8).map((c) => [`${c.action === "used" ? "Used" : "Blocked"}: ${(c.detail ?? "other").replace("_", " ")}`, c.count])] as [string, number][]).map(([k, v]) => (
          <div key={k}><dt className="text-xs text-fg-subtle">{k}</dt><dd className="font-semibold tabular-nums text-fg">{v}</dd></div>
        ))}
      </dl>
      <p className="px-6 py-3 text-xs text-fg-subtle">fal cost is our estimate and includes failed clips that reached fal. Margin values credits at the lowest price anyone pays for them.</p>
    </Card>
  );
}
