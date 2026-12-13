import type { NextRequest } from "next/server";
import { collectionClipsRequest } from "@clipiro/shared";
import { DELETE as webRemove, POST as webAdd } from "@/app/api/clip-collections/[id]/clips/route";
import { callWeb, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/mobile/v1/collections/:id/clips { clipIds } → { ok }: add them.
// One already there is left alone; the web route checks every clip is the caller's.
export const POST = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const body = await parseBody(req, collectionClipsRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webAdd, req, body.data, "POST", { id: (await params).id });
  return r.status >= 400 ? webError(r) : mobileJson({ ok: true });
});

// DELETE /api/mobile/v1/collections/:id/clips { clipIds } → { ok }: take them out.
export const DELETE = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const body = await parseBody(req, collectionClipsRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webRemove, req, body.data, "DELETE", { id: (await params).id });
  return r.status >= 400 ? webError(r) : mobileJson({ ok: true });
});
