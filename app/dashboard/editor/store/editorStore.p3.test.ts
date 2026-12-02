// Editor Phase 3: timecode, loop, canvas colour.

import { describe, expect, it } from "vitest";
import { useEditorStore } from "./editorStore";
import { fmtTimecode } from "../components/PreviewControls";
import { DEFAULT_DOC, validateDoc } from "@/lib/editor/types";

const st = () => useEditorStore.getState();

describe("timecode", () => {
  it("shows minutes, seconds and frames at the project rate", () => {
    expect(fmtTimecode(61.5, 30)).toBe("00:01:01:15");
    expect(fmtTimecode(2.999, 24)).toBe("00:00:02:23");
  });
});

describe("canvas colour", () => {
  it("stores a colour and drops it again for black", () => {
    st().loadProject("p", structuredClone(DEFAULT_DOC), 1);
    st().setBackground("#112233");
    expect(st().doc.background).toBe("#112233");
    expect(validateDoc(st().doc)).toBeNull();
    st().setBackground("#000000");
    expect(st().doc.background).toBeUndefined();
  });

  it("rejects a malformed colour", () => {
    expect(validateDoc({ ...structuredClone(DEFAULT_DOC), background: "red" })).toMatch(/background/);
  });
});
