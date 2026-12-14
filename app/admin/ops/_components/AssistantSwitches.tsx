"use client";

// Who can use Clipiro AI: each switch can be off, admins only, a share of
// users, or everyone (lib/assistant/switches.ts).

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { useToast } from "@/app/components/ui/Toast";
import type { Rollout } from "@/lib/assistant/switches";
import type { Headers } from "./types";

interface Row { id: string; label: string; detail: string; rollout: Rollout }
const QUERY_KEY = ["admin-assistant"];
const MODES: { value: Rollout["mode"]; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "admins", label: "Admins only" },
  { value: "percent", label: "A share of users" },
  { value: "on", label: "Everyone" },
];

export function AssistantSwitches({ headers }: { headers: Headers }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/admin/assistant", { headers: headers() });
      if (!res.ok) throw new Error("Failed to load");
      return (await res.json()) as { switches: Row[] };
    },
  });
  const patch = useMutation({
    mutationFn: async (body: { id: string; rollout: Rollout }) => {
      const res = await fetch("/api/admin/assistant", { method: "PATCH", headers: headers(), body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.issues?.[0]?.message ?? json.error ?? "Update failed");
      return json as { switches: Row[] };
    },
    onSuccess: (next) => {
      queryClient.setQueryData(QUERY_KEY, next);
      showToast("Saved. It can take a minute to reach everyone.", "success");
    },
    onError: (e: Error) => showToast(e.message, "error"),
  });

  return (
    <Card shadow padding="md" className="lg:col-span-2">
      <h2 className="text-sm font-bold text-fg mb-1">Clipiro AI</h2>
      <p className="text-xs text-fg-subtle mb-3">Who can use the assistant. Admins are included in every setting except Off.</p>
      {isError && <p className="text-xs text-error">Couldn’t load these switches.</p>}
      <ul className="divide-y divide-line">
        {data?.switches.map((s) => (
          // Keyed by the saved value too, so the form restarts from what was saved.
          <SwitchRow key={`${s.id}:${JSON.stringify(s.rollout)}`} row={s} saving={patch.isPending} onSave={(rollout) => patch.mutate({ id: s.id, rollout })} />
        ))}
      </ul>
    </Card>
  );
}

function SwitchRow({ row, saving, onSave }: { row: Row; saving: boolean; onSave: (r: Rollout) => void }) {
  const saved = row.rollout;
  const [mode, setMode] = useState<Rollout["mode"]>(saved.mode);
  const [percent, setPercent] = useState(String(saved.mode === "percent" ? saved.percent : 10));
  const n = Number(percent);
  const valid = mode !== "percent" || (Number.isInteger(n) && n >= 1 && n <= 99);
  const changed = mode !== saved.mode || (saved.mode === "percent" && n !== saved.percent);
  const field = "text-sm bg-surface-2 border border-line rounded-lg px-3 py-2 text-fg";
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-semibold text-fg">{row.label}</p>
        <p className="text-xs text-fg-subtle">{row.detail}</p>
      </div>
      <select aria-label={`Who can use: ${row.label}`} value={mode} onChange={(e) => setMode(e.target.value as Rollout["mode"])} className={field}>
        {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
      </select>
      {mode === "percent" && (
        <label className="flex items-center gap-1 text-sm text-fg-muted">
          <input type="number" min={1} max={99} aria-label={`Percent of users: ${row.label}`} value={percent} onChange={(e) => setPercent(e.target.value)} className={`${field} w-20`} />%
        </label>
      )}
      <Button variant="primary" size="sm" disabled={!changed || !valid || saving} onClick={() => onSave(mode === "percent" ? { mode, percent: n } : { mode })}>Save</Button>
    </li>
  );
}
