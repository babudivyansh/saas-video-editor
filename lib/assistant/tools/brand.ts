import { SchemaType } from "@google/generative-ai";
import { BRAND_FONT_SIZE, CAPTION_FONTS, type BrandKitPatch } from "@clipiro/shared";
import { getUserTier } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { int, str } from "./args";
import { pickCaptions, pickColour, styleName } from "./caption-styles";
import type { ActionPlan, ActTool, ReadTool, Tool } from "./types";

// The brand kit (PRD S8-3): read it, and change it with Undo. Both go through
// lib/mobile/brand-kit.ts, the service the app already uses: the most recent
// kit, made on the first save, with the same checks (a logo is their own
// image; a caption style their plan includes).

type Fact = NonNullable<ActionPlan["items"][number]["facts"]>[number];
/** The kit's own columns that a change can touch, as stored. */
const FIELDS = ["name", "fontName", "fontSize", "baseColor", "highlightColor", "outlineColor", "shadowColor", "captionTemplateId", "logoUrl"] as const;
type Field = (typeof FIELDS)[number];
type Stored = Partial<Record<Field, string | number | null>>;

const latest = (userId: string) => prisma.brandKit.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" } });
const pick = (row: Record<string, unknown>, keys: readonly string[]): Stored => Object.fromEntries(keys.map((k) => [k, (row[k] ?? null) as string | number | null]));

const getBrandKit: ReadTool = {
  level: "read",
  clients: ["web"],
  status: "Looking at your brand kit…",
  declaration: {
    name: "get_brand_kit",
    description: "Their brand kit: name, logo, caption font and size, colours (text, highlight, outline, shadow) and caption style. It is put on clips from a clip's panel.",
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  run: async (ctx) => {
    const { getBrandKit: read } = await import("@/lib/mobile/brand-kit");
    const kit = await read(ctx.userId);
    if (!kit) return { result: { kit: null, note: "They have no brand kit yet. change_brand_kit makes one." } };
    return { result: { kit: { name: kit.name, logo: !!kit.logoUrl, font: kit.fontName, fontSize: kit.fontSize, textColour: kit.baseColor, highlight: kit.highlightColor, outline: kit.outlineColor, shadow: kit.shadowColor, captionStyle: styleName(kit.captionTemplateId) } } };
  },
};

const COLOUR_ARGS = { textColour: "baseColor", highlight: "highlightColor", outline: "outlineColor", shadow: "shadowColor" } as const;

const changeBrandKit: ActTool = {
  level: "undo",
  clients: ["web"],
  status: "Changing your brand kit…",
  declaration: {
    name: "change_brand_kit",
    description: "Changes their brand kit (or makes one): only what they asked for. Happens at once, with an Undo button.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        name: { type: SchemaType.STRING },
        font: { type: SchemaType.STRING, format: "enum", enum: [...CAPTION_FONTS] },
        fontSize: { type: SchemaType.INTEGER, description: `${BRAND_FONT_SIZE.min} to ${BRAND_FONT_SIZE.max}.` },
        textColour: { type: SchemaType.STRING, description: "As #RRGGBB, or a colour name." },
        highlight: { type: SchemaType.STRING, description: "The colour of the word being said. As #RRGGBB, or a colour name." },
        outline: { type: SchemaType.STRING, description: "As #RRGGBB, or a colour name." },
        shadow: { type: SchemaType.STRING, description: "As #RRGGBB, or a colour name." },
        logoId: { type: SchemaType.STRING, description: "An image in their Assets to use as the logo, by id." },
        logo: { type: SchemaType.STRING, description: "That image by the words they called it, or \"none\" to remove the logo." },
        captionStyle: { type: SchemaType.STRING, description: "A caption style by name, colour or mood." },
      },
    },
  },
  prepare: async (ctx, args) => {
    const patch: BrandKitPatch = {};
    const name = str(args.name, 100);
    if (name) patch.name = name;
    const font = str(args.font, 40);
    if (font) {
      const f = CAPTION_FONTS.find((x) => x.toLowerCase() === font.toLowerCase());
      if (!f) return { error: `That font isn't one of the caption fonts: ${CAPTION_FONTS.join(", ")}.` };
      patch.fontName = f;
    }
    if (args.fontSize != null) patch.fontSize = Math.round(int(args.fontSize, BRAND_FONT_SIZE.min, BRAND_FONT_SIZE.max, 64) / BRAND_FONT_SIZE.step) * BRAND_FONT_SIZE.step;
    for (const [arg, field] of Object.entries(COLOUR_ARGS)) {
      const asked = str(args[arg], 30);
      if (!asked) continue;
      const c = pickColour(asked);
      if (!c) return { error: `"${asked}" isn't a colour Clipiro knows. Ask for it as #RRGGBB.` };
      patch[field] = c.toLowerCase();
    }
    const logo = str(args.logo, 80);
    const logoId = str(args.logoId, 64);
    if (/^(none|no logo|remove|off)$/i.test(logo)) patch.logoAssetId = null;
    else if (logo || logoId) {
      const img = await prisma.asset.findFirst({ where: { userId: ctx.userId, kind: "image", status: "ready", archivedAt: null, ...(logoId ? { id: logoId } : { name: { contains: logo, mode: "insensitive" } }) }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (!img) return { error: "No image in their Assets matches that. Look with list_assets, or ask them to attach the logo with the paperclip." };
      patch.logoAssetId = img.id;
    }
    const style = str(args.captionStyle, 60);
    if (style) {
      const current = (await latest(ctx.userId))?.captionTemplateId ?? null;
      const picked = pickCaptions(style, await getUserTier(ctx.userId), current);
      if ("error" in picked) return picked;
      patch.captionTemplateId = picked.id;
    }
    if (!Object.keys(patch).length) return { error: "Nothing to change. Ask what they'd like changed." };
    return { payload: { ids: ["kit"], patch: patch as Record<string, string | number | null> } };
  },
  describe: async (ctx, p) => {
    const patch = p.patch as BrandKitPatch;
    const facts: Fact[] = [];
    if (patch.name) facts.push({ key: "title", value: patch.name });
    if (patch.fontName) facts.push({ key: "font", value: patch.fontName });
    if (patch.fontSize) facts.push({ key: "size", value: String(patch.fontSize) });
    for (const [arg, field] of Object.entries(COLOUR_ARGS)) if (patch[field]) facts.push({ key: arg as Fact["key"], value: patch[field]! });
    if (patch.logoAssetId !== undefined) {
      const name = patch.logoAssetId ? (await prisma.asset.findFirst({ where: { id: patch.logoAssetId, userId: ctx.userId }, select: { name: true } }))?.name : null;
      facts.push({ key: "logo", value: name ?? "—" });
    }
    if (patch.captionTemplateId !== undefined) facts.push({ key: "captions", value: styleName(patch.captionTemplateId) });
    const kit = await latest(ctx.userId);
    return { kind: "changeBrandKit", title: "Change the brand kit", items: [{ id: "kit", label: kit?.name ?? patch.name ?? "My brand", facts }] };
  },
  perform: async (ctx, p) => {
    const { saveBrandKit, BrandKitError } = await import("@/lib/mobile/brand-kit");
    const before = await latest(ctx.userId);
    try {
      await saveBrandKit(ctx.userId, p.patch as BrandKitPatch);
    } catch (e) {
      if (e instanceof BrandKitError) return { items: { kit: { state: "failed", note: "error", why: e.message } } };
      throw e;
    }
    const after = await latest(ctx.userId);
    if (!after) return { items: { kit: { state: "failed", note: "error" } } };
    const changed = FIELDS.filter((f) => !before || before[f] !== after[f]);
    return {
      items: { kit: { state: "done" } },
      undo: { kitId: after.id, created: !before, before: before ? pick(before, changed) : {}, after: pick(after, changed) },
    };
  },
  // Puts back each field it changed, unless that field has been changed again since.
  // A kit it made is removed again, unless something on it has changed since.
  undo: async (ctx, data) => {
    const d = data as { kitId: string; created: boolean; before: Stored; after: Stored };
    const kit = await prisma.brandKit.findFirst({ where: { id: d.kitId, userId: ctx.userId } });
    if (!kit) return 0;
    const still = (Object.keys(d.after) as Field[]).filter((f) => kit[f] === d.after[f]);
    if (d.created) {
      if (still.length !== Object.keys(d.after).length) return 0;
      await prisma.brandKit.delete({ where: { id: kit.id } });
      return 1;
    }
    if (!still.length) return 0;
    await prisma.brandKit.update({ where: { id: kit.id }, data: Object.fromEntries(still.map((f) => [f, d.before[f] ?? null])) });
    return still.length;
  },
};

export const BRAND_TOOLS: Record<string, Tool> = { get_brand_kit: getBrandKit, change_brand_kit: changeBrandKit };
