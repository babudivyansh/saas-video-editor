import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { resignMediaUrl } from "@/lib/signed-media";

// GET /api/tools/image-generator/history?cursor=<generationId>
// The user's finished generations, newest first, read from the Generation
// rows the generator writes (result.url + result.moreImages, plus the
// settings Remix needs). Replaces the browser-only list the page kept in
// localStorage, which held unsigned URLs and was gone on any other device.

const PAGE = 24;

interface StoredImage { url?: unknown; assetId?: unknown }
interface StoredResult {
  url?: unknown;
  model?: unknown;
  mode?: unknown;
  prompt?: unknown;
  ratio?: unknown;
  stylePreset?: unknown;
  styleId?: unknown;
  brandKitId?: unknown;
  useBrandLogo?: unknown;
  clipId?: unknown;
  frameAssetId?: unknown;
  faceAssetId?: unknown;
  referenceAssetIds?: unknown;
  thumbnailTitle?: unknown;
  thumbnailPreset?: unknown;
  negativePrompt?: unknown;
  moreImages?: unknown;
}

const s = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

async function toItem(row: { id: string; createdAt: Date; modelId: string | null; prompt: string | null; resultAssetId: string | null; result: unknown }) {
  const r = (row.result ?? {}) as StoredResult;
  const raw: { url: string; assetId: string | null }[] = [];
  if (s(r.url)) raw.push({ url: s(r.url)!, assetId: row.resultAssetId });
  if (Array.isArray(r.moreImages)) {
    for (const im of r.moreImages as StoredImage[]) if (s(im?.url)) raw.push({ url: s(im.url)!, assetId: s(im.assetId) });
  }
  const images = await Promise.all(raw.map(async (im) => ({ url: (await resignMediaUrl(im.url)) ?? im.url, assetId: im.assetId })));
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    images,
    settings: {
      mode: r.mode === "thumbnail" ? "thumbnail" : "image",
      // Rows from before Image Studio kept only the model in result; the
      // prompt is on the Generation itself.
      prompt: typeof r.prompt === "string" ? r.prompt : row.prompt ?? "",
      model: s(r.model) ?? row.modelId,
      ratio: s(r.ratio),
      stylePreset: s(r.stylePreset),
      styleId: s(r.styleId),
      brandKitId: s(r.brandKitId),
      useBrandLogo: r.useBrandLogo === true,
      clipId: s(r.clipId),
      frameAssetId: s(r.frameAssetId),
      faceAssetId: s(r.faceAssetId),
      referenceAssetIds: Array.isArray(r.referenceAssetIds) ? r.referenceAssetIds.filter((x): x is string => typeof x === "string") : [],
      thumbnailTitle: s(r.thumbnailTitle),
      thumbnailPreset: s(r.thumbnailPreset),
      negativePrompt: s(r.negativePrompt),
    },
  };
}

async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const cursor = req.nextUrl.searchParams.get("cursor");
  if (cursor && !/^[\w-]{8,64}$/.test(cursor)) return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });

  const rows = await prisma.generation.findMany({
    where: { userId: auth.userId, toolSlug: "image-generator", status: "completed" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, createdAt: true, modelId: true, prompt: true, resultAssetId: true, result: true },
  });
  const page = rows.slice(0, PAGE);
  const items = (await Promise.all(page.map(toItem))).filter((i) => i.images.length > 0);
  return NextResponse.json({ items, nextCursor: rows.length > PAGE ? page[page.length - 1].id : null });
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:image-generator:history" });
