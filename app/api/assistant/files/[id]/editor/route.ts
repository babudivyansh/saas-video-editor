import { NextResponse } from "next/server";
import { withApi } from "@/lib/api-handler";
import { createFromAsset } from "@/lib/mobile/editor";
import { withRateLimit } from "@/lib/with-rate-limit";

// POST /api/assistant/files/[id]/editor → { href }: "Open in editor" on a
// Clipiro AI result card. Makes a new editor draft around that file from the
// person's own Assets (the same as the app's), only when they press it.
export const POST = withRateLimit(
  withApi<{ id: string }>(async (_req, { auth, params }) => {
    const made = await createFromAsset(auth.userId, params.id);
    if (made === "not-found") return NextResponse.json({ error: "That file is no longer in Assets." }, { status: 404 });
    if (made === "not-ready") return NextResponse.json({ error: "That file is still being processed. Try again in a moment." }, { status: 409 });
    return NextResponse.json({ href: `/dashboard/editor?projectId=${encodeURIComponent(made.projectId)}` });
  }),
  { limit: 20, windowSec: 60, keyBy: "user", name: "assistant:open-in-editor" },
);
