import { describe, expect, it } from "vitest";
import { brandColors, composeImagePrompt, imageFileName, kitColorToHex } from "./compose";
import { editShapeInput, geminiEditRatio } from "./shape";
import { PROMPT_TEMPLATES, STYLE_PRESETS, THUMBNAIL_PRESETS } from "./presets";
import { IMAGE_MODELS } from "@/lib/models/imageModels";
import { getEditModel } from "@/lib/models/editModels";

describe("composeImagePrompt", () => {
  it("passes a plain prompt through untouched", () => {
    expect(composeImagePrompt({ mode: "image", prompt: "  a red fox  ", references: [] })).toBe("a red fox");
  });

  it("puts the user's words first, then style, saved style and brand colours", () => {
    const out = composeImagePrompt({
      mode: "image",
      prompt: "a red fox",
      stylePresetId: "anime",
      savedStylePrompt: "teal and orange",
      brand: { colors: ["#FF0055"], hasLogo: false },
      references: [],
    });
    expect(out.startsWith("a red fox Style: anime")).toBe(true);
    expect(out).toContain("Style notes: teal and orange.");
    expect(out).toContain("brand colours #FF0055");
  });

  it("ignores an unknown style id instead of sending it", () => {
    expect(composeImagePrompt({ mode: "image", prompt: "x", stylePresetId: "<script>", references: [] })).toBe("x");
  });

  it("describes every reference image in the order it is sent, with the output shape", () => {
    const out = composeImagePrompt({ mode: "image", prompt: "x", ratio: "9:16", references: ["face", "style", "logo"] });
    expect(out).toContain("image 1 is the creator's face");
    expect(out).toContain("image 2 is a style reference");
    expect(out).toContain("image 3 is the brand logo");
    expect(out).toContain("Output a portrait 9:16 image.");
  });

  it("thumbnails quote the title exactly, and ask for no text without one", () => {
    const withTitle = composeImagePrompt({ mode: "thumbnail", prompt: "", thumbnailTitle: 'He said "wow"', thumbnailPresetId: "big-number", references: [] });
    expect(withTitle).toContain(`reads exactly "He said 'wow'"`);
    expect(withTitle).toContain("Look: one huge number");
    expect(composeImagePrompt({ mode: "thumbnail", prompt: "goa vlog", references: [] })).toContain("No text in the image.");
  });
});

describe("brand kit colours", () => {
  it("reads ASS (&HAABBGGRR, reversed) and plain hex", () => {
    expect(kitColorToHex("&H000055FF")).toBe("#FF5500");
    expect(kitColorToHex("&H0055FF&")).toBe("#FF5500");
    expect(kitColorToHex("#00a968")).toBe("#00A968");
    expect(kitColorToHex("red")).toBeNull();
  });

  it("drops white, black and duplicates", () => {
    expect(brandColors({ highlightColor: "&H000055FF", baseColor: "&H00FFFFFF", outlineColor: "#ff5500" })).toEqual(["#FF5500"]);
  });
});

describe("imageFileName", () => {
  it("makes a readable slug from the prompt", () => {
    expect(imageFileName("A red fox, in the snow!")).toBe("a-red-fox-in-the-snow.png");
    expect(imageFileName("A red fox", "jpg", 1)).toBe("a-red-fox-2.jpg");
    expect(imageFileName("")).toBe("clipiro-image.png");
    expect(imageFileName("दिवाली की रात")).toMatch(/\.png$/);
  });
});

describe("edit endpoint shapes", () => {
  it("uses each endpoint's own key, and sends nothing for a ratio it lacks", () => {
    expect(editShapeInput("edit-nano-banana-2", "16:9")).toEqual({ aspect_ratio: "16:9" });
    expect(editShapeInput("edit-seedream-5", "9:16")).toEqual({ image_size: "portrait_16_9" });
    expect(editShapeInput("edit-gpt-image-2", "3:2")).toEqual({});
    expect(editShapeInput("edit-flux-kontext", "5:4")).toEqual({});
    expect(geminiEditRatio("21:9")).toBe("21:9");
    expect(geminiEditRatio("7:3")).toBeUndefined();
  });

  it("every generator model that claims references points at a real edit model", () => {
    for (const m of IMAGE_MODELS) {
      if (m.editModelId) expect(getEditModel(m.editModelId), m.id).toBeDefined();
    }
    // Text-only by design: fal has no edit endpoint for them.
    expect(IMAGE_MODELS.filter((m) => !m.editModelId).map((m) => m.id).sort()).toEqual(["ideogram-4", "krea-2"]);
  });
});

describe("presets", () => {
  it("have unique ids, and templates only use shapes every model offers", () => {
    for (const list of [STYLE_PRESETS, THUMBNAIL_PRESETS, PROMPT_TEMPLATES]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    const common = ["1:1", "4:3", "3:4", "16:9", "9:16"];
    for (const t of PROMPT_TEMPLATES) expect(common, t.id).toContain(t.ratio);
  });
});
