"use client";

// Admin → Dashboard → Acquisition: where this window's signups came from, and
// which of those channels bring people who run AutoClip and pay. Data:
// lib/admin/signup-sources.ts via the "acquisition" metrics section.

import { useState } from "react";
import { ChartContainer } from "./ui";
import type { SignupSourceRow } from "@/lib/admin/signup-sources";

export interface SignupSources {
  bySource: SignupSourceRow[];
  byLanding: SignupSourceRow[];
}

const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "—");

export function SignupSourcesCard({ data, range }: { data: SignupSources; range: number }) {
  const [view, setView] = useState<"source" | "landing">("source");
  const rows = view === "source" ? data.bySource : data.byLanding;
  const total = rows.reduce((s, r) => s + r.signups, 0);
  const top = Math.max(1, ...rows.map((r) => r.signups));

  return (
    <ChartContainer
      title="Signup sources"
      subtitle={`Where the last ${range} days' signups came from, and how many ran AutoClip and paid`}
    >
      <div role="tablist" aria-label="Group signups by" className="mb-3 -mt-1 flex gap-0.5 border-b border-line">
        {(["source", "landing"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`-mb-px border-b-2 px-3 py-1.5 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              view === v ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg"
            }`}
          >
            {v === "source" ? "By source" : "By landing page"}
          </button>
        ))}
      </div>

      {total === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">No signups in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-fg-subtle">
                <th scope="col" className="pb-2 font-semibold">{view === "source" ? "Source" : "Landing page"}</th>
                <th scope="col" className="pb-2 pl-3 text-right font-semibold">Signups</th>
                <th scope="col" className="pb-2 pl-3 text-right font-semibold">Ran AutoClip</th>
                <th scope="col" className="pb-2 pl-3 text-right font-semibold">Paid</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.source} className="border-t border-line">
                  <td className="py-2 pr-3">
                    <span className="block max-w-[320px] truncate text-fg" title={r.source}>{r.source}</span>
                    <span className="mt-1 block h-1 rounded-full bg-primary/70" style={{ width: `${(r.signups / top) * 100}%` }} aria-hidden="true" />
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums text-fg">
                    {r.signups} <span className="text-[11px] text-fg-subtle">{pct(r.signups, total)}</span>
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums text-fg">
                    {r.ranAutoClip} <span className="text-[11px] text-fg-subtle">{pct(r.ranAutoClip, r.signups)}</span>
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums text-fg">
                    {r.paid} <span className="text-[11px] text-fg-subtle">{pct(r.paid, r.signups)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 border-t border-line pt-3 text-[11px] text-fg-muted">
            A UTM-tagged link wins over the referrer, so tag ad, email and creator links. &ldquo;Not recorded&rdquo; = signed up before tracking began (19 Nov) or declined marketing cookies.
          </p>
        </div>
      )}
    </ChartContainer>
  );
}
