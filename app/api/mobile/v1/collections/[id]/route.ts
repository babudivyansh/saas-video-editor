import type { NextRequest } from "next/server";
import { collectionNameRequest } from "@clipiro/shared";
import { DELETE as webDelete, PATCH as webRename } from "@/app/api/clip-collections/[id]/route";
import { getCollection } from "@/lib/mobile/projects";
import { callWeb, mobileError, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/mobile/v1/collections/:id → { id, name, clips }.
export const GET = withMobileAuth(async (_req: NextRequest, auth, { params }: Ctx) => {
  const c = await getCollection(auth.userId, (await params).id);
  return c ? mobileJson(c) : mobileError(404, "Collection not found");
});

// PATCH /api/mobile/v1/collections/:id { name } → { ok }.
export const PATCH = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const body = await parseBody(req, collectionNameRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webRename, req, { name: body.data.name }, "PATCH", { id: (await params).id });
  return r.status >= 400 ? webError(r) : mobileJson({ ok: true });
});

// DELETE /api/mobile/v1/collections/:id → { ok }. Its clips stay in their projects.
export const DELETE = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const r = await callWeb(webDelete, req, undefined, "DELETE", { id: (await params).id });
  return r.status >= 400 ? webError(r) : mobileJson({ ok: true });
});
