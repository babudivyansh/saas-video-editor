import type { NextRequest } from "next/server";
import { collectionNameRequest, collectionsResponse } from "@clipiro/shared";
import { GET as webList, POST as webCreate } from "@/app/api/clip-collections/route";
import { callWeb, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";

// Clip collections (PROJ-006): the web's own routes, in the app's shapes.

// GET /api/mobile/v1/collections → { collections, favorites }.
export const GET = withMobileAuth(async (req: NextRequest) => {
  const r = await callWeb(webList, req, undefined, "GET");
  if (r.status >= 400) return webError(r);
  return mobileJson(collectionsResponse.parse({ collections: r.json.collections, favorites: (r.json.favorites as { clipCount: number }).clipCount }));
});

// POST /api/mobile/v1/collections { name } → 201 the collection.
export const POST = withMobileAuth(async (req: NextRequest) => {
  const body = await parseBody(req, collectionNameRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webCreate, req, { name: body.data.name });
  if (r.status >= 400) return webError(r);
  return mobileJson(r.json.collection, 201);
});
