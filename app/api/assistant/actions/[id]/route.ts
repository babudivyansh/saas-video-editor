import { onAction } from "@/lib/assistant/action-routes";
import { readAction } from "@/lib/assistant/actions";
import { withRateLimit } from "@/lib/with-rate-limit";

// GET /api/assistant/actions/[id] → { action }: how it stands now. A card with a
// background job asks every few seconds until it ends.
export const GET = withRateLimit(
  onAction((ctx, id) => readAction(ctx.userId, id)),
  { limit: 120, windowSec: 60, keyBy: "user", name: "assistant:action" },
);
