import type { NextRequest } from "next/server";
import { duplicateProject } from "@/lib/mobile/projects";
import { mobileError, mobileJson, withMobileAuth } from "@/lib/mobile/http";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/mobile/v1/projects/:id/duplicate → 201 { projectId }: a copy of an
// editor project, as a new draft (PROJ-004).
export const POST = withRateLimit(
  withMobileAuth(async (_req: NextRequest, auth, { params }: { params: Promise<{ id: string }> }) => {
    const r = await duplicateProject(auth.userId, (await params).id);
    if (r === "not-found") return mobileError(404, "Project not found");
    if (r === "not-editor") return mobileError(409, "Only editor projects can be duplicated.", { code: "not_editor" });
    return mobileJson(r, 201);
  }),
  { limit: 20, windowSec: 60, keyBy: "user", name: "mobile:project-duplicate" },
);
