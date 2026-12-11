import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";
import { MAX_SAVED_STYLES, MAX_STYLE_PROMPT } from "@/lib/image-studio/presets";

// Image Studio saved styles and characters.
//   GET   the user's styles, newest first
//   POST  { name, prompt, referenceAssetIds } -> a new style
// A style is words plus up to three of the user's own image assets; the
// generator sends those as references (lib/image-studio/sources.ts), which is
// what keeps a face or a mascot the same across images.

const MAX_NAME = 40;
const MAX_STYLE_IMAGES = 3;

async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const styles = await prisma.imageStyle.findMany({
    where: { userId: auth.userId },
    orderBy: { updatedAt: "desc" },
    take: MAX_SAVED_STYLES,
    select: { id: true, name: true, prompt: true, referenceAssetIds: true, updatedAt: true },
  });
  return NextResponse.json({ styles });
}

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { name?: unknown; prompt?: unknown; referenceAssetIds?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const ids = Array.isArray(body?.referenceAssetIds)
    ? [...new Set(body.referenceAssetIds.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))]
    : [];

  if (!name) return NextResponse.json({ error: "Give the style a name." }, { status: 400 });
  if (name.length > MAX_NAME) return NextResponse.json({ error: `Keep the name under ${MAX_NAME} characters.` }, { status: 400 });
  if (prompt.length > MAX_STYLE_PROMPT) return NextResponse.json({ error: `Keep the description under ${MAX_STYLE_PROMPT} characters.` }, { status: 400 });
  if (ids.length > MAX_STYLE_IMAGES) return NextResponse.json({ error: `A style can keep at most ${MAX_STYLE_IMAGES} images.` }, { status: 400 });
  if (!prompt && ids.length === 0) return NextResponse.json({ error: "Describe the style or add an image to it." }, { status: 400 });

  // Only the user's own image assets: a style never points at someone else's file.
  if (ids.length) {
    const owned = await prisma.asset.count({ where: { id: { in: ids }, userId: auth.userId, kind: "image", archivedAt: null } });
    if (owned !== ids.length) return NextResponse.json({ error: "An image you picked isn't in your Assets any more." }, { status: 404 });
  }

  const count = await prisma.imageStyle.count({ where: { userId: auth.userId } });
  if (count >= MAX_SAVED_STYLES) {
    return NextResponse.json({ error: `You can keep ${MAX_SAVED_STYLES} saved styles. Delete one to add another.` }, { status: 409 });
  }

  const style = await prisma.imageStyle.create({
    data: { userId: auth.userId, name, prompt, referenceAssetIds: ids },
    select: { id: true, name: true, prompt: true, referenceAssetIds: true, updatedAt: true },
  });
  return NextResponse.json({ style }, { status: 201 });
}

export const GET = withRateLimit(handleGET, { limit: 60, windowSec: 60, keyBy: "user", name: "tools:image-generator:styles" });
export const POST = withRateLimit(handlePOST, { limit: 20, windowSec: 60, keyBy: "user", name: "tools:image-generator:styles:create" });
