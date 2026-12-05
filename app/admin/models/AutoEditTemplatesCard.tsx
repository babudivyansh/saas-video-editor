"use client";

// Admin tuning for Auto Edit's templates (/api/admin/auto-edit-templates):
// a few numbers per style over the built-in recipe, applied to the next edit
// with no deploy. Empty = the built-in value.

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/app/components/ui/Card";
import { Button } from "@/app/components/ui/Button";
import { useToast } from "@/app/components/ui/Toast";
import { TUNABLE, type TemplateOverrides, type TunableKey } from "@/lib/auto-edit/template-overrides";

type Defaults = Record<string, { label: string; values: Record<TunableKey, number> }>;
const KEYS = Object.keys(TUNABLE) as TunableKey[];

export function AutoEditTemplatesCard({ headers }: { headers: () => Record<string, string> }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [templateId, setTemplateId] = useState("bold-talker");
  const [draft, setDraft] = useState<Partial<Record<TunableKey, string>>>({});
  const { data } = useQuery({
    queryKey: ["admin-auto-edit-templates"],
    queryFn: async () => {
      const res = await fetch("/api/admin/auto-edit-templates", { headers: headers() });
      if (!res.ok) throw new Error("Failed to load Auto Edit templates");
      return (await res.json()) as { overrides: TemplateOverrides; defaults: Defaults };
    },
  });
  const save = useMutation({
    mutationFn: async (values: Record<string, number | null>) => {
      const res = await fetch("/api/admin/auto-edit-templates", { method: "PATCH", headers: headers(), body: JSON.stringify({ templateId, values }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).issues?.[0]?.message ?? "Update failed");
    },
    onSuccess: () => { setDraft({}); void queryClient.invalidateQueries({ queryKey: ["admin-auto-edit-templates"] }); showToast("Saved — applies to the next edit", "success"); },
    onError: (e: Error) => showToast(e.message, "error"),
  });

  if (!data) return null;
  const def = data.defaults[templateId];
  const over = data.overrides[templateId] ?? {};
  const shown = (k: TunableKey) => draft[k] ?? (over[k] !== undefined ? String(over[k]) : "");

  function submit() {
    const values: Record<string, number | null> = {};
    for (const k of KEYS) {
      const v = draft[k];
      if (v === undefined) continue;
      values[k] = v.trim() === "" ? null : Number(v);
    }
    if (Object.keys(values).length) save.mutate(values);
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <h2 className="text-lg font-semibold text-fg">Auto Edit templates</h2>
        <p className="text-sm text-fg-muted">Tune a style without a deploy. Empty fields use the built-in value (shown faded).</p>
      </div>
      <label className="flex flex-col gap-1 text-sm text-fg-muted">
        Template
        <select
          value={templateId}
          onChange={(e) => { setTemplateId(e.target.value); setDraft({}); }}
          className="h-10 rounded-xl border border-line-strong bg-surface-2 px-3 text-sm text-fg outline-none focus-visible:border-emerald-bright"
        >
          {Object.entries(data.defaults).map(([id, d]) => (
            <option key={id} value={id}>{d.label}{data.overrides[id] ? " (tuned)" : ""}</option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {KEYS.map((k) => (
          <label key={k} className="flex flex-col gap-1 text-sm text-fg-muted">
            <span>{TUNABLE[k].label} <span className="text-fg-subtle">({TUNABLE[k].min}–{TUNABLE[k].max})</span></span>
            <input
              type="number"
              inputMode="decimal"
              min={TUNABLE[k].min}
              max={TUNABLE[k].max}
              step={TUNABLE[k].step}
              value={shown(k)}
              placeholder={def ? String(def.values[k]) : ""}
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
              className="h-10 rounded-xl border border-line-strong bg-surface-2 px-3 text-sm text-fg placeholder:text-fg-subtle outline-none focus-visible:border-emerald-bright"
            />
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <Button type="button" disabled={save.isPending || Object.keys(draft).length === 0} onClick={submit}>Save</Button>
        {Object.keys(over).length > 0 && (
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => save.mutate(Object.fromEntries(KEYS.map((k) => [k, null])))}>Reset to built-in</Button>
        )}
      </div>
    </Card>
  );
}
