import { getStylePreset, getThumbnailPreset } from "@/lib/image-studio/presets";

// Turns what the user picked (prompt, style chip, saved style, brand kit,
// Thumbnail Studio fields, reference images) into the one prompt a model
// receives. Pure and server-free so it is unit-tested and the route stays a
// thin shell. The user's own words always come first: they are what the model
// should weigh most.

/** What each reference image is, in the order the images are sent. */
export type ReferenceRole = "frame" | "face" | "reference" | "style" | "logo";

export interface ComposeInput {
  mode: "image" | "thumbnail";
  /** The user's own prompt (may be empty in Thumbnail Studio when a title or frame says enough). */
  prompt: string;
  ratio?: string;
  stylePresetId?: string | null;
  /** A saved style's description. */
  savedStylePrompt?: string | null;
  brand?: { colors: string[]; hasLogo: boolean } | null;
  thumbnailTitle?: string | null;
  thumbnailPresetId?: string | null;
  /** Roles of the reference images, in the order they reach the model. */
  references: ReferenceRole[];
}

const ROLE_TEXT: Record<ReferenceRole, string> = {
  frame: "a frame from the creator's video: keep its main subject and setting recognisable",
  face: "the creator's face: keep this person's identity, face and hair exactly the same",
  reference: "a reference image: use its subject or composition as guidance",
  style: "a style reference: match its look, colours and mood, not its content",
  logo: "the brand logo: place it small and unchanged in a corner",
};

function orientation(ratio: string | undefined): string | null {
  if (!ratio) return null;
  const [w, h] = ratio.split(":").map(Number);
  if (!w || !h) return null;
  return w === h ? "square" : w > h ? "landscape" : "portrait";
}

/** Strips characters that would read as instructions or break the quoted title. */
export function cleanTitle(title: string): string {
  return title.replace(/["“”]/g, "'").replace(/\s+/g, " ").trim();
}

export function composeImagePrompt(i: ComposeInput): string {
  const parts: string[] = [];
  const own = i.prompt.trim();

  if (i.mode === "thumbnail") {
    const look = getThumbnailPreset(i.thumbnailPresetId);
    const title = i.thumbnailTitle ? cleanTitle(i.thumbnailTitle) : "";
    parts.push("An eye-catching video thumbnail designed to get clicks: one clear focal point, bold contrast, readable at a small size.");
    if (own) parts.push(own);
    if (look) parts.push(`Look: ${look.prompt}.`);
    if (title) parts.push(`Large, bold title text that reads exactly "${title}", spelled correctly, high contrast, with a thick outline or shadow so it stays readable.`);
    else parts.push("No text in the image.");
  } else if (own) {
    parts.push(own);
  }

  const style = getStylePreset(i.stylePresetId);
  if (style) parts.push(`Style: ${style.prompt}.`);
  if (i.savedStylePrompt?.trim()) parts.push(`Style notes: ${i.savedStylePrompt.trim()}.`);

  if (i.brand && i.brand.colors.length) {
    parts.push(`Use the brand colours ${i.brand.colors.join(", ")} as the main accents.`);
  }

  if (i.references.length) {
    const list = i.references.map((r, n) => `image ${n + 1} is ${ROLE_TEXT[r]}`).join("; ");
    parts.push(`Reference images: ${list}.`);
  }

  const o = orientation(i.ratio);
  if (o && i.references.length) parts.push(`Output a ${o} ${i.ratio} image.`);

  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * A brand-kit colour as #RRGGBB. Kits store caption colours in ASS order
 * (&HAABBGGRR, byte order reversed from hex; see lib/ass-color.ts); a plain
 * hex value is accepted too. null when it is neither.
 */
export function kitColorToHex(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toUpperCase();
  const m = /^&H([0-9A-Fa-f]{6,8})&?$/.exec(v);
  if (!m) return null;
  const bgr = m[1].slice(-6);
  return `#${bgr.slice(4, 6)}${bgr.slice(2, 4)}${bgr.slice(0, 2)}`.toUpperCase();
}

/** Colours from a brand kit, de-duplicated, accent first. White and black say nothing about a brand, so they are left out. */
export function brandColors(kit: { highlightColor?: string | null; baseColor?: string | null; outlineColor?: string | null }): string[] {
  const out: string[] = [];
  for (const c of [kit.highlightColor, kit.baseColor, kit.outlineColor]) {
    const hex = kitColorToHex(c);
    if (hex && hex !== "#FFFFFF" && hex !== "#000000" && !out.includes(hex)) out.push(hex);
  }
  return out;
}

/** A readable download name from a prompt: "a-red-fox-in-snow.png". */
export function imageFileName(prompt: string, ext = "png", index?: number): string {
  const slug = prompt
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .split(/\s+/)
    .slice(0, 8)
    .join("-")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "clipiro-image"}${index != null ? `-${index + 1}` : ""}.${ext}`;
}
