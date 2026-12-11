// How a chosen shape reaches each edit endpoint when the generator runs with
// reference images. Keys and enums copied from fal's OpenAPI schemas
// (https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=…, read
// 2026-12-11): the Nano Banana family and FLUX Kontext take `aspect_ratio`
// slugs; Seedream, GPT Image and Qwen take `image_size` presets. A ratio an
// endpoint has no value for sends nothing, and the route crops the result to
// the shape instead (fitToRatio in lib/photo-edit/image-prep.ts).

const NANO_RATIOS = ["21:9", "16:9", "3:2", "4:3", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16"];
const KONTEXT_RATIOS = ["21:9", "16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16"];
const IMAGE_SIZE: Record<string, string> = {
  "1:1": "square_hd",
  "4:3": "landscape_4_3",
  "3:4": "portrait_4_3",
  "16:9": "landscape_16_9",
  "9:16": "portrait_16_9",
};

export function editShapeInput(editModelId: string, ratio: string | undefined): Record<string, unknown> {
  if (!ratio) return {};
  switch (editModelId) {
    case "edit-nano-banana-2":
    case "edit-nano-banana-pro":
      return NANO_RATIOS.includes(ratio) ? { aspect_ratio: ratio } : {};
    case "edit-flux-kontext":
      return KONTEXT_RATIOS.includes(ratio) ? { aspect_ratio: ratio } : {};
    case "edit-seedream-5":
    case "edit-gpt-image-2":
    case "edit-qwen-2":
      return IMAGE_SIZE[ratio] ? { image_size: IMAGE_SIZE[ratio] } : {};
    default:
      return {};
  }
}

/** Gemini 2.5 Flash Image's ratios (Google's imageConfig and fal's nano-banana/edit share them). */
export function geminiEditRatio(ratio: string | undefined): string | undefined {
  return ratio && NANO_RATIOS.includes(ratio) ? ratio : undefined;
}
