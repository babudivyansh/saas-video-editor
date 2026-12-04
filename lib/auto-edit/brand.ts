// Brand kit auto-apply (PRD Phase 3: "brand kit (logo, fonts, colours) applied
// automatically when the user has one"). The kit's caption template replaces
// the style's, its highlight colour becomes the graphics accent, and its logo
// sits small in the top-right corner for the whole edit. The Fine-tune switch
// "Use my brand kit" turns it off for a run. Pure apart from loadBrandKit.

import { prisma } from "@/lib/prisma";
import { isKnownTemplateId } from "@clipiro/shared/caption-templates";
import { parseS3Url } from "@/lib/s3-url";
import type { AutoEditFormat, AutoEditTemplate } from "./templates";

export interface AutoEditBrand {
  name: string;
  captionTemplateId: string | null;
  /** #rrggbb */
  accent: string | null;
  logoAssetId: string | null;
}

/** An ASS colour (&HAABBGGRR or &HBBGGRR) as #rrggbb; null when it isn't one. */
export function assToHex(ass: string | null | undefined): string | null {
  const m = /^&H([0-9A-Fa-f]{6,8})&?$/.exec(ass ?? "");
  if (!m) return null;
  const v = m[1]!.slice(-6); // BBGGRR
  return `#${v.slice(4, 6)}${v.slice(2, 4)}${v.slice(0, 2)}`.toLowerCase();
}

/** Black or white, whichever reads on `hex`. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? "#111111" : "#ffffff";
}

/** The template with the kit applied (captions stay off if the run switched them off). */
export function applyBrandKit(t: AutoEditTemplate, brand: AutoEditBrand | null): AutoEditTemplate {
  if (!brand) return t;
  const out = structuredClone(t);
  if (brand.captionTemplateId && out.captionTemplateId && isKnownTemplateId(brand.captionTemplateId)) out.captionTemplateId = brand.captionTemplateId;
  if (brand.accent) {
    out.graphics.accent = brand.accent;
    out.graphics.onAccent = inkOn(brand.accent);
  }
  return out;
}

/** Where the logo sits: small, top right, clear of the hook title and progress bar. */
export function logoPlacement(format: AutoEditFormat): { x: number; y: number; scalePct: number } {
  return format === "long" ? { x: 0.93, y: 0.08, scalePct: 0.08 } : { x: 0.87, y: 0.055, scalePct: 0.16 };
}

/** The user's latest brand kit, with its logo resolved to one of their own image assets. */
export async function loadBrandKit(userId: string): Promise<AutoEditBrand | null> {
  const kit = await prisma.brandKit.findFirst({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: { name: true, captionTemplateId: true, highlightColor: true, logoUrl: true },
  });
  if (!kit) return null;
  let logoAssetId: string | null = null;
  const key = kit.logoUrl ? parseS3Url(kit.logoUrl)?.key : null;
  if (key) {
    const asset = await prisma.asset.findFirst({ where: { userId, s3Key: key, kind: "image", archivedAt: null }, select: { id: true } });
    logoAssetId = asset?.id ?? null;
  }
  return { name: kit.name, captionTemplateId: kit.captionTemplateId, accent: assToHex(kit.highlightColor), logoAssetId };
}
