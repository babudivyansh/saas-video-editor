// Image Studio presets: the style chips, the Thumbnail Studio looks and the
// prompt gallery. No server imports: the workspace shows these lists and the
// route turns the chosen ids into prompt text with lib/image-studio/compose.ts,
// so a client can never send arbitrary "style" text that skips the prompt cap.

export interface StylePreset {
  id: string;
  label: string;
  /** Appended to the prompt. Written for every model: plain words, no weights or tags. */
  prompt: string;
}

export const STYLE_PRESETS: readonly StylePreset[] = [
  { id: "photo", label: "Photo", prompt: "photorealistic photograph, natural light, sharp focus, true-to-life colours" },
  { id: "cinematic", label: "Cinematic", prompt: "cinematic film still, dramatic lighting, shallow depth of field, rich colour grade" },
  { id: "anime", label: "Anime", prompt: "anime illustration, clean line art, vibrant cel shading" },
  { id: "3d", label: "3D render", prompt: "polished 3D render, soft global illumination, smooth materials" },
  { id: "illustration", label: "Illustration", prompt: "detailed digital illustration, bold shapes, painterly texture" },
  { id: "watercolor", label: "Watercolour", prompt: "soft watercolour painting on textured paper, gentle washes of colour" },
  { id: "comic", label: "Comic", prompt: "comic book art, inked outlines, halftone shading, punchy colours" },
  { id: "neon", label: "Neon", prompt: "neon-lit night scene, glowing pink and cyan lights, high contrast" },
  { id: "minimal", label: "Minimal", prompt: "minimal flat design, clean background, limited colour palette, lots of space" },
  { id: "vintage", label: "Vintage film", prompt: "vintage 35mm film photo, warm tones, light grain, faded highlights" },
  { id: "product", label: "Product shot", prompt: "studio product photography, seamless backdrop, softbox lighting, crisp reflections" },
] as const;

export function getStylePreset(id: string | null | undefined): StylePreset | undefined {
  return id ? STYLE_PRESETS.find((s) => s.id === id) : undefined;
}

// ── Thumbnail Studio ──────────────────────────────────────────────────────

export interface ThumbnailPreset {
  id: string;
  label: string;
  /** One line under the chip. */
  hint: string;
  /** The look, in words every model follows. */
  prompt: string;
}

export const THUMBNAIL_PRESETS: readonly ThumbnailPreset[] = [
  {
    id: "reaction",
    label: "Big reaction",
    hint: "Expressive face, bold title",
    prompt: "the person shows a big, expressive reaction (surprised, excited) filling one side of the frame, bright saturated background, strong rim light",
  },
  {
    id: "before-after",
    label: "Before / after",
    hint: "Split-screen comparison",
    prompt: "split-screen before-and-after layout with a clear dividing line, the left side dull and the right side vivid, arrows pointing to the change",
  },
  {
    id: "big-number",
    label: "Big number",
    hint: "One huge number or stat",
    prompt: "one huge number or statistic as the focal point, bold graphic shapes, high contrast colours",
  },
  {
    id: "how-to",
    label: "How-to",
    hint: "Clear subject, step feel",
    prompt: "clean tutorial look, the main subject large and centred, simple background, a subtle arrow or circle highlighting the key detail",
  },
  {
    id: "versus",
    label: "Versus",
    hint: "This vs that",
    prompt: "a versus layout with two subjects facing each other, a bold VS in the middle, contrasting colour on each side",
  },
  {
    id: "clean",
    label: "Clean & premium",
    hint: "Minimal, calm, high-end",
    prompt: "minimal premium look, soft gradient background, lots of space, elegant lighting",
  },
] as const;

export function getThumbnailPreset(id: string | null | undefined): ThumbnailPreset | undefined {
  return id ? THUMBNAIL_PRESETS.find((p) => p.id === id) : undefined;
}

/** Shapes Thumbnail Studio offers: YouTube (16:9) and Shorts/Reels covers (9:16). */
export const THUMBNAIL_RATIOS = ["16:9", "9:16"] as const;
export const MAX_THUMBNAIL_TITLE = 60;

// ── Prompt gallery ────────────────────────────────────────────────────────

export interface PromptTemplate {
  id: string;
  title: string;
  category: "Thumbnails" | "B-roll" | "Social" | "Product" | "Art";
  prompt: string;
  ratio: string;
  styleId?: string;
}

// Ratios are ones every model offers (1:1, 4:3, 3:4, 16:9, 9:16), so picking
// a template never lands on a shape the selected model would refuse.
export const PROMPT_TEMPLATES: readonly PromptTemplate[] = [
  { id: "yt-tech", title: "Tech review thumbnail", category: "Thumbnails", ratio: "16:9", styleId: "cinematic",
    prompt: "A sleek new smartphone floating above a glowing desk, dramatic blue and orange light, empty space on the right for a title" },
  { id: "yt-food", title: "Food recipe thumbnail", category: "Thumbnails", ratio: "16:9", styleId: "photo",
    prompt: "Close-up of a steaming plate of butter chicken with naan, warm kitchen light, steam rising, appetising colours" },
  { id: "broll-city", title: "City B-roll", category: "B-roll", ratio: "9:16", styleId: "cinematic",
    prompt: "Busy Mumbai street at golden hour, traffic light trails, people crossing, wide shot" },
  { id: "broll-nature", title: "Nature B-roll", category: "B-roll", ratio: "16:9", styleId: "photo",
    prompt: "Misty green hills of Munnar at sunrise, tea plantations in neat rows, soft fog in the valley" },
  { id: "broll-workspace", title: "Desk setup", category: "B-roll", ratio: "9:16", styleId: "photo",
    prompt: "Cosy creator desk setup at night, laptop, ring light, plants, warm lamp glow, top-down view" },
  { id: "social-quote", title: "Quote background", category: "Social", ratio: "1:1", styleId: "minimal",
    prompt: "Calm abstract background with soft gradients and gentle shapes, plenty of empty space in the centre for text" },
  { id: "social-festival", title: "Festival post", category: "Social", ratio: "1:1", styleId: "illustration",
    prompt: "Diwali night with rows of glowing diyas, rangoli patterns and fireworks in a deep blue sky" },
  { id: "social-podcast", title: "Podcast cover", category: "Social", ratio: "1:1", styleId: "neon",
    prompt: "Studio microphone in the centre surrounded by glowing sound waves, dark background" },
  { id: "product-skincare", title: "Skincare product", category: "Product", ratio: "3:4", styleId: "product",
    prompt: "A frosted glass serum bottle on a wet stone with green leaves, soft morning light" },
  { id: "product-sneaker", title: "Sneaker hero shot", category: "Product", ratio: "4:3", styleId: "product",
    prompt: "A white running sneaker mid-air with dust splashing around it, bold orange background" },
  { id: "art-character", title: "Mascot character", category: "Art", ratio: "1:1", styleId: "3d",
    prompt: "A friendly round robot mascot waving, big eyes, pastel colours, simple background" },
  { id: "art-poster", title: "Retro travel poster", category: "Art", ratio: "3:4", styleId: "vintage",
    prompt: "Retro travel poster of Jaipur's Hawa Mahal at sunset, flat warm colours, bold shapes" },
] as const;

/** Reference images one generation may use, all sources together (frame, face, references, style, logo). */
export const MAX_USER_REFERENCES = 4;
/** Images one generation may return. */
export const MAX_IMAGE_VARIATIONS = 4;
/** Saved styles per user. */
export const MAX_SAVED_STYLES = 20;
export const MAX_STYLE_PROMPT = 400;
