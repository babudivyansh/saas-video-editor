import { prisma } from "@/lib/prisma";
import { ownBucketKey } from "@/lib/signed-media";
import { brandColors, type ReferenceRole } from "@/lib/image-studio/compose";
import { MAX_USER_REFERENCES } from "@/lib/image-studio/presets";

// Everything the Image Generator can send a model besides the prompt, loaded
// and ownership-checked before any credit is charged: the user's own image
// assets, a frame (cover) from one of their clips, a saved style, a brand kit
// and its logo. Every image is returned as an S3 key from a row the caller
// owns; nothing a client sends is ever fetched as a URL.

const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

export class SourceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "SourceError";
  }
}

export interface LoadedRef {
  role: ReferenceRole;
  s3Key: string;
  assetId: string | null;
}

export interface SourceRequest {
  clipId?: unknown;
  frameAssetId?: unknown;
  faceAssetId?: unknown;
  referenceAssetIds?: unknown;
  styleId?: unknown;
  brandKitId?: unknown;
  useBrandLogo?: unknown;
}

export interface LoadedSources {
  refs: LoadedRef[];
  savedStyle: { id: string; name: string; prompt: string } | null;
  brand: { id: string; name: string; colors: string[]; hasLogo: boolean } | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length <= 64 ? v : null);

/** One of the user's own image assets, as a reference. */
async function imageAsset(userId: string, id: string, role: ReferenceRole): Promise<LoadedRef> {
  const asset = await prisma.asset.findFirst({
    where: { id, userId, archivedAt: null },
    select: { id: true, s3Key: true, kind: true, mimeType: true, size: true },
  });
  if (!asset) throw new SourceError("An image you picked isn't in your Assets any more.", 404);
  if (asset.kind !== "image" || !/^image\/(png|jpe?g|webp)$/.test(asset.mimeType)) {
    throw new SourceError("Reference images must be JPG, PNG or WebP.");
  }
  if (Number(asset.size) > MAX_SOURCE_BYTES) throw new SourceError("A reference image is over 20 MB. Use a smaller file.");
  return { role, s3Key: asset.s3Key, assetId: asset.id };
}

export async function loadSources(userId: string, body: SourceRequest): Promise<LoadedSources> {
  const refs: LoadedRef[] = [];

  // A frame from the user's video: a clip's cover, or an image they chose.
  const clipId = str(body.clipId);
  const frameAssetId = str(body.frameAssetId);
  if (clipId) {
    const clip = await prisma.clip.findFirst({
      where: { id: clipId, project: { userId } },
      select: { thumbnailUrl: true },
    });
    if (!clip) throw new SourceError("That clip isn't yours or no longer exists.", 404);
    const key = ownBucketKey(clip.thumbnailUrl);
    if (!key) throw new SourceError("This clip has no cover frame yet. Pick another clip, or choose an image.");
    refs.push({ role: "frame", s3Key: key, assetId: null });
  } else if (frameAssetId) {
    refs.push(await imageAsset(userId, frameAssetId, "frame"));
  }

  const faceAssetId = str(body.faceAssetId);
  if (faceAssetId) refs.push(await imageAsset(userId, faceAssetId, "face"));

  const refIds = Array.isArray(body.referenceAssetIds)
    ? [...new Set(body.referenceAssetIds.map(str).filter((x): x is string => !!x))]
    : [];
  if (refIds.length > MAX_USER_REFERENCES) throw new SourceError(`Add at most ${MAX_USER_REFERENCES} reference images.`);
  for (const id of refIds) refs.push(await imageAsset(userId, id, "reference"));

  let savedStyle: LoadedSources["savedStyle"] = null;
  const styleId = str(body.styleId);
  if (styleId) {
    const style = await prisma.imageStyle.findFirst({
      where: { id: styleId, userId },
      select: { id: true, name: true, prompt: true, referenceAssetIds: true },
    });
    if (!style) throw new SourceError("That saved style no longer exists.", 404);
    savedStyle = { id: style.id, name: style.name, prompt: style.prompt };
    for (const id of style.referenceAssetIds.slice(0, 3)) {
      // A style's image the user has since deleted is skipped, not fatal: the
      // words still carry the look.
      const r = await imageAsset(userId, id, "style").catch((e) => (e instanceof SourceError ? null : Promise.reject(e)));
      if (r) refs.push(r);
    }
  }

  let brand: LoadedSources["brand"] = null;
  const brandKitId = str(body.brandKitId);
  if (brandKitId) {
    const kit = await prisma.brandKit.findFirst({
      where: { id: brandKitId, userId },
      select: { id: true, name: true, highlightColor: true, baseColor: true, outlineColor: true, logoUrl: true },
    });
    if (!kit) throw new SourceError("That brand kit no longer exists.", 404);
    let hasLogo = false;
    const logoKey = body.useBrandLogo === true ? ownBucketKey(kit.logoUrl) : null;
    if (logoKey) {
      // The logo must be one of the user's own assets, the same rule Autopilot applies.
      const asset = await prisma.asset.findFirst({ where: { userId, s3Key: logoKey, kind: "image", archivedAt: null }, select: { id: true } });
      if (asset) {
        refs.push({ role: "logo", s3Key: logoKey, assetId: asset.id });
        hasLogo = true;
      }
    }
    brand = { id: kit.id, name: kit.name, colors: brandColors(kit), hasLogo };
  }

  return { refs, savedStyle, brand };
}
