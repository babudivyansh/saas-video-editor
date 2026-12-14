import { SchemaType } from "@google/generative-ai";
import { bestOnline, BLOCK_LABELS, DAYS_SHORT } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { buildAudience } from "@/lib/mobile/social";
import { loadAccounts } from "@/lib/social/queries";
import type { Tool } from "./types";

// Posting: when to post. (Scheduling arrives in Sprint 5.)

const PROVIDERS = ["youtube", "instagram", "facebook"] as const;
type PostProvider = (typeof PROVIDERS)[number];
const providerOf = (v: unknown): PostProvider => (PROVIDERS as readonly string[]).includes(v as string) ? (v as PostProvider) : "youtube";

/** The next time it's `day` (0 = Monday) at `hour` in the time zone, as an ISO string. */
export function nextAt(day: number, hour: number, tz: string, now: Date): string {
  const local = new Date(now.toLocaleString("en-US", { timeZone: tz }));
  const offsetMs = local.getTime() - now.getTime();
  const target = new Date(local);
  const dow = (local.getDay() + 6) % 7;
  target.setDate(local.getDate() + ((day - dow + 7) % 7));
  target.setHours(hour, 0, 0, 0);
  if (target.getTime() <= local.getTime() + 15 * 60_000) target.setDate(target.getDate() + 7);
  return new Date(target.getTime() - offsetMs).toISOString();
}

/** When people generally watch, for an account with no audience data yet. */
const GENERAL_BEST: Record<PostProvider, { day: number; hour: number }> = {
  youtube: { day: 4, hour: 18 }, // Friday evening
  instagram: { day: 2, hour: 19 }, // Wednesday evening
  facebook: { day: 3, hour: 13 }, // Thursday lunchtime
};

export const POSTING_TOOLS: Record<string, Tool> = {
  suggest_posting_time: {
    level: "read",
    status: "Checking when your audience is online…",
    declaration: {
      name: "suggest_posting_time",
      description: "The best time to post on a platform: from the person's own audience when their account is connected and has data, otherwise general guidance. Shows it as a card.",
      parameters: { type: SchemaType.OBJECT, properties: { platform: { type: SchemaType.STRING, format: "enum", enum: [...PROVIDERS] } } },
    },
    run: async (ctx, args) => {
      const provider = providerOf(args.platform);
      const paid = (await getUserTier(ctx.userId)) !== "free";
      const account = paid ? (await loadAccounts(ctx.userId)).find((a) => a.provider === provider && a.status === "active") : undefined;
      if (account) {
        const audience = await buildAudience(account, ctx.tz).catch(() => null);
        if (audience && audience.online.some((row) => row.some((v) => v > 0))) {
          const best = bestOnline(audience.online);
          const hour = best.block * 4 + 2;
          const label = `${DAYS_SHORT[best.day]} around ${BLOCK_LABELS[best.block]}`;
          return { card: { type: "best_time", provider, at: nextAt(best.day, hour, ctx.tz, ctx.now), label, source: "audience" }, result: { from: "the person's own audience", best: label } };
        }
      }
      const g = GENERAL_BEST[provider];
      const label = `${DAYS_SHORT[g.day]} around ${g.hour > 12 ? `${g.hour - 12} PM` : `${g.hour} PM`}`;
      return {
        card: { type: "best_time", provider, at: nextAt(g.day, g.hour, ctx.tz, ctx.now), label, source: "general" },
        result: { from: account ? "general guidance (not enough audience data yet)" : "general guidance (no connected account with data)", best: label },
      };
    },
  },
};
