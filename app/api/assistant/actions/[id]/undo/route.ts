import { onAction } from "@/lib/assistant/action-routes";
import { undoAction } from "@/lib/assistant/actions";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/assistant/actions/[id]/undo → { action }: puts a small change back.
export const POST = withRateLimit(
  onAction((ctx, id) => undoAction(ctx, id)),
  { limit: 30, windowSec: 60, keyBy: "user", name: "assistant:undo" },
);
