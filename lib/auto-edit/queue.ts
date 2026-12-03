// The "auto-edit" render queue. One place creates it so the boot-time worker
// (instrumentation-workers.ts) and the API route share the same instance
// (createRenderQueue caches by name either way).

import { createRenderQueue, type RenderQueue } from "@/lib/render-queue";
import { autoEditJob, type AutoEditPayload } from "./run";

export function getAutoEditQueue(): RenderQueue<AutoEditPayload> {
  return createRenderQueue<AutoEditPayload>("auto-edit", autoEditJob);
}
