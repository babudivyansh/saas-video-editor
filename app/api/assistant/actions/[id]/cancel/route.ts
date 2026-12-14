import { onAction } from "@/lib/assistant/action-routes";
import { cancelAction } from "@/lib/assistant/actions";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/assistant/actions/[id]/cancel → { action }: drops a card nobody has pressed.
export const POST = withRateLimit(
  onAction((ctx, id) => cancelAction(ctx.userId, id)),
  { limit: 30, windowSec: 60, keyBy: "user", name: "assistant:cancel" },
);
