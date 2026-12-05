import { describe, expect, it } from "vitest";
import { audioCheckFrom, combineAdjust, correctionAdjust, voicePlan } from "./analyze";
import { parseAstatsLog } from "@/utils/ffmpeg-render";
import { cleanVoiceFilter } from "@/lib/editor/filtergraph";
import { DEFAULT_DOC, validateDoc, type TimelineDoc } from "@/lib/editor/types";

const ASTATS = `[Parsed_astats_1 @ 0x1] Channel: 1
[Parsed_astats_1 @ 0x1] Peak level dB: -9.0
[Parsed_astats_1 @ 0x1] Overall
[Parsed_astats_1 @ 0x1] Peak level dB: -0.050000
[Parsed_astats_1 @ 0x1] RMS level dB: -21.5
[Parsed_astats_1 @ 0x1] Peak count: 400.000000
[Parsed_astats_1 @ 0x1] Noise floor dB: -47.25
[Parsed_astats_1 @ 0x1] Number of samples: 1000000
`;

describe("audio check", () => {
  it("reads the Overall block of an astats log", () => {
    expect(parseAstatsLog(ASTATS)).toEqual({ noiseFloorDb: -47.25, peakDb: -0.05, rmsDb: -21.5, peakCount: 400, samples: 1_000_000 });
  });

  it("a noisy, clipping take gets strong denoise + de-clip", () => {
    const check = audioCheckFrom(parseAstatsLog(ASTATS));
    expect(check.clippedShare).toBeCloseTo(0.0004);
    expect(voicePlan(check)).toEqual({ denoise: "strong", declip: true });
  });

  it("a quiet room gets the light clean-up; no measurement still cleans lightly", () => {
    expect(voicePlan({ noiseFloorDb: -70, peakDb: -3, rmsDb: -20, clippedShare: 0 })).toEqual({ denoise: "light" });
    expect(voicePlan(null)).toEqual({ denoise: "light" });
  });

  it("peaks below full scale are never clipping", () => {
    expect(audioCheckFrom({ noiseFloorDb: -60, peakDb: -2, rmsDb: -20, peakCount: 9000, samples: 1000 }).clippedShare).toBe(0);
  });

  it("the voice chain only de-clips when asked", () => {
    expect(cleanVoiceFilter({ denoise: "light" })).not.toContain("adeclip");
    expect(cleanVoiceFilter({ denoise: "strong", declip: true })).toMatch(/^adeclip,highpass=f=80,afftdn=nr=18/);
  });
});

describe("colour correction", () => {
  it("lifts a dark, flat, blue take toward a neutral, mid exposure (partly)", () => {
    const fix = correctionAdjust({ y: 70, spread: 110, sat: 20, u: 134, v: 122 })!;
    expect(fix.brightness).toBeGreaterThan(0.05);
    expect(fix.contrast).toBeGreaterThan(1.1);
    expect(fix.warmth).toBeGreaterThan(0);
    expect(fix.saturation).toBe(1);
  });

  it("leaves a well-exposed, neutral take alone", () => {
    expect(correctionAdjust({ y: 119, spread: 175, sat: 25, u: 128, v: 128.5 })).toBeNull();
    expect(correctionAdjust(null)).toBeNull();
  });

  it("stacks the correction under the template's look, keeping its grade and vignette", () => {
    const look = { brightness: 0.02, contrast: 1.1, saturation: 1.2, warmth: 0.2, vignette: 0.3, grade: { shadows: { hue: 200, amount: 0.2 } } };
    const out = combineAdjust({ brightness: 0.1, contrast: 1.2, saturation: 1, warmth: 0.1 }, look);
    expect(out).toMatchObject({ brightness: 0.12, contrast: 1.32, saturation: 1.2, warmth: 0.3, vignette: 0.3 });
    expect(out.grade).toEqual(look.grade);
    expect(combineAdjust({ brightness: 0.3, contrast: 1.5, saturation: 2, warmth: 1 }, look)).toMatchObject({ brightness: 0.3, contrast: 1.5, saturation: 2, warmth: 1 });
  });
});

describe("doc fields", () => {
  const doc = (patch: Partial<TimelineDoc>) => ({ ...structuredClone(DEFAULT_DOC), ...patch });
  it("validates cleanVoice", () => {
    expect(validateDoc(doc({ cleanVoice: { denoise: "light" } }))).toBeNull();
    expect(validateDoc(doc({ cleanVoice: { denoise: "loud" } as never }))).toBe("invalid cleanVoice");
  });
  it("validates an overlay's colour fine-tune", () => {
    const overlay = { type: "overlay", id: "o1", assetId: "a", srcIn: 0, timelineStart: 0, duration: 2, volume: 0, muted: true, x: 0.5, y: 0.5, scalePct: 1, lane: 0 } as const;
    const ok = doc({ tracks: { ...DEFAULT_DOC.tracks, overlay: [{ ...overlay, adjust: { brightness: 0.1, contrast: 1.1, saturation: 1, warmth: 0 } }] } });
    expect(validateDoc(ok)).toBeNull();
    const bad = doc({ tracks: { ...DEFAULT_DOC.tracks, overlay: [{ ...overlay, adjust: { brightness: 2, contrast: 1, saturation: 1, warmth: 0 } }] } });
    expect(validateDoc(bad)).toBe("overlay clip invalid adjust");
  });
});

describe("correction strength", () => {
  it("is firmer when most of the take is badly lit", async () => {
    const { correctionStrength, CORRECTION_STRENGTH } = await import("./analyze");
    const shot = (lighting: "ok" | "dark", s: number, e: number) => ({ startSec: s, endSec: e, type: "talking_head" as const, lighting, faces: [] });
    expect(correctionStrength({ shots: [shot("dark", 0, 8), shot("ok", 8, 10)], speakerFace: {}, pointers: [] })).toBe(0.8);
    expect(correctionStrength({ shots: [shot("dark", 0, 2), shot("ok", 2, 10)], speakerFace: {}, pointers: [] })).toBe(CORRECTION_STRENGTH);
    expect(correctionStrength(null)).toBe(CORRECTION_STRENGTH);
  });
});
