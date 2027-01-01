import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, changesText, cheaperOption, fitForm, formPrice } from "./form";
import { CAMERA_MOVES, VIDEO_IDEAS, toggleMove } from "./prompts";
import { screenVideoPrompt } from "./policy";
import { checkClipSettings } from "./settings";
import { VIDEO_MODELS } from "@/lib/models/videoModels";

const img = (id: string) => ({ id, url: "u", name: id });

describe("switching model", () => {
  it("keeps what fits and names what changed", () => {
    const form = { ...DEFAULT_FORM, prompt: "A cat", aspect: "5:2" as const, seconds: 15, sound: false, count: 3, start: img("a") };
    const r = fitForm({ ...form, modelId: "muse-video-2" }, "pro");
    expect(r.form).toMatchObject({ prompt: "A cat", seconds: 15, sound: false, count: 3, start: img("a"), aspect: "9:16", quality: "720p" });
    expect(changesText(r.changes)).toBe("Shape is now 9:16.");
  });
  it("shortens for an end image and drops one the model can't take", () => {
    const form = { ...DEFAULT_FORM, modelId: "gemini-omni-flash-1.2", seconds: 15, start: img("a"), end: img("b") };
    expect(fitForm(form, "pro")).toMatchObject({ form: { seconds: 10 }, changes: ["length is now 10 seconds"] });
    expect(fitForm({ ...form, modelId: DEFAULT_FORM.modelId, quality: "720p" }, "pro").form).toMatchObject({ end: null, seconds: 15 });
    expect(fitForm({ ...form, start: null }, "pro").form.end).toBeNull();
  });
  it("drops a quality the plan doesn't have", () => {
    const form = { ...DEFAULT_FORM, modelId: "minimax-h3-max-turbo", quality: "1080p" as const };
    expect(fitForm(form, "creator").form.quality).toBe("768p");
    expect(fitForm(form, "pro").changes).toEqual([]);
  });
  it("always ends in something the server accepts", () => {
    for (const from of VIDEO_MODELS) for (const to of VIDEO_MODELS) for (const seconds of [5, 10, 15]) for (const end of [null, img("b")]) {
      const { form } = fitForm({ ...DEFAULT_FORM, prompt: "A cat", modelId: to.id, quality: from.qualities[0].id, aspect: from.aspects[from.aspects.length - 1], seconds, start: img("a"), end }, "studio");
      const check = checkClipSettings({ ...form, startAssetId: form.start?.id, endAssetId: form.end?.id }, "studio");
      expect(check.ok, `${from.id} to ${to.id}`).toBe(true);
    }
  });
});

describe("not enough credits", () => {
  it("suggests the best clip the balance covers", () => {
    const form = { ...DEFAULT_FORM, modelId: "happy-wan" };
    expect(formPrice(form).credits).toBe(20);
    expect(cheaperOption(form, "creator", 10)).toMatchObject({ credits: 10 });
    expect(cheaperOption(form, "free", 7)).toMatchObject({ modelId: DEFAULT_FORM.modelId, quality: "720p", credits: 6 });
    expect(cheaperOption(form, "free", 7, {}, [DEFAULT_FORM.modelId])).toMatchObject({ modelId: "minimax-h3-max-turbo", quality: "480p" });
    expect(cheaperOption(form, "free", 1)).toBeNull();
  });
});

describe("prompts", () => {
  it("adds and removes a camera move", () => {
    const t = CAMERA_MOVES[0].text;
    expect(toggleMove("A cat", t)).toBe(`A cat ${t}`);
    expect(toggleMove(`A cat ${t} At night.`, t)).toBe("A cat At night.");
  });
  it("offers only ideas that pass our own policy and settings", () => {
    for (const i of VIDEO_IDEAS) {
      expect(screenVideoPrompt(i.prompt).allowed, i.id).toBe(true);
      expect(checkClipSettings({ modelId: DEFAULT_FORM.modelId, ...i }, "free").ok, i.id).toBe(true);
    }
  });
});
