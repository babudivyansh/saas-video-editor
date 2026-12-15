"use client";

import type { AssistantActionView } from "@clipiro/shared";
import { clipHref } from "@/lib/project-links";
import { AssistantLink } from "./AssistantLink";

const clock = (sec: number) => `${Math.floor(Math.round(sec) / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;

/** Clips side by side, each opening in its project. */
export function ClipStrip({ projectId, clips }: Pick<NonNullable<AssistantActionView["result"]>, "projectId" | "clips">) {
  return (
    <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {clips.map((c) => (
        <li key={c.id} className="w-28 flex-shrink-0">
          <AssistantLink href={clipHref(projectId, c.id)} className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
            <span className="relative block aspect-[9/16] overflow-hidden rounded-xl bg-surface-3">
              {c.thumbnailUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL
                <img src={c.thumbnailUrl} alt="" className="h-full w-full object-cover" />
              )}
              {c.score !== null && <span className="absolute left-1.5 top-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-primary">{c.score}</span>}
              <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] tabular-nums text-white">{clock(c.durationSec)}</span>
            </span>
            <span className="mt-1.5 line-clamp-2 block text-xs text-fg-muted">{c.title}</span>
          </AssistantLink>
        </li>
      ))}
    </ul>
  );
}
