import { z } from "zod";
import { onAction } from "@/lib/assistant/action-routes";
import { confirmAction, MAX_ITEMS } from "@/lib/assistant/actions";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/assistant/actions/[id]/confirm { items? } → { action }
//
// The click that lets Clipiro AI do what a card says. The only way to approve
// anything: the model has no tool for it. `items` is the rows left on the card.
const body = z.object({ items: z.array(z.string().min(1).max(64)).min(1).max(MAX_ITEMS).optional() }).strict();

export const POST = withRateLimit(
  onAction(async (ctx, id, req) => {
    const parsed = body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return { ok: false, status: 400, error: "Invalid request", code: "invalid_request" };
    return confirmAction(ctx, id, parsed.data.items);
  }),
  { limit: 20, windowSec: 60, keyBy: "user", name: "assistant:confirm" },
);
