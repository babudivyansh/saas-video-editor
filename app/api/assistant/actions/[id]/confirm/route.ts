import { z } from "zod";
import { onAction } from "@/lib/assistant/action-routes";
import { confirmAction, MAX_ITEMS } from "@/lib/assistant/actions";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/assistant/actions/[id]/confirm { items?, gapCredits?, consent? } → { action }
//
// The click that lets Clipiro AI do what a card says. The only way to approve
// anything: the model has no tool for it. `items` is the rows left on the card;
// `gapCredits` the AI credits they chose to pay for missing Clip Minutes;
// `consent` their tick that they may use the faces in a Face Swap.
const body = z.object({ items: z.array(z.string().min(1).max(64)).min(1).max(MAX_ITEMS).optional(), gapCredits: z.number().int().positive().max(10_000).optional(), consent: z.literal(true).optional() }).strict();

export const POST = withRateLimit(
  onAction(async (ctx, id, req) => {
    const parsed = body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return { ok: false, status: 400, error: "Invalid request", code: "invalid_request" };
    return confirmAction(ctx, id, { keep: parsed.data.items, gapCredits: parsed.data.gapCredits, consent: parsed.data.consent });
  }),
  { limit: 20, windowSec: 60, keyBy: "user", name: "assistant:confirm" },
);
