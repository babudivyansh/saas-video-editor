import { describe, expect, it } from "vitest";
import { TIMELINE_ORIGIN_PX, TRACK_HEADER_PX, fitZoom, tOf, timeAtClientX, xOf } from "./geometry";
import { fmtRulerLabel } from "./TimeRuler";
import { LAYOUT_LIMITS, clampSize, useLayoutPrefs } from "../../store/layoutPrefs";

describe("timeline geometry", () => {
  it("puts second 0 after the start gutter", () => {
    expect(xOf(0, 80)).toBe(TIMELINE_ORIGIN_PX);
    expect(xOf(2, 80)).toBe(TIMELINE_ORIGIN_PX + 160);
  });

  it("round-trips time and pixels, never below 0", () => {
    expect(tOf(xOf(3.25, 50), 50)).toBeCloseTo(3.25);
    expect(tOf(0, 50)).toBe(0);
    expect(tOf(TIMELINE_ORIGIN_PX - 5, 50)).toBe(0);
  });

  it("reads the time under a pointer past the sticky header column", () => {
    const scroller = { scrollLeft: 100, getBoundingClientRect: () => ({ left: 10 }) } as unknown as HTMLElement;
    // clientX 10 + header + origin + 100px scrolled − 100 = second 0 at the view's start... plus 40px = 0.5 s at 80 px/s.
    const clientX = 10 + TRACK_HEADER_PX + TIMELINE_ORIGIN_PX - 100 + 40;
    expect(timeAtClientX(clientX, scroller, 80)).toBeCloseTo(0.5);
  });

  it("fits a duration into the visible lanes", () => {
    const z = fitZoom(60, 1000);
    expect(xOf(60, z)).toBeLessThan(1000);
    expect(xOf(60, z)).toBeGreaterThan(900);
  });
});

describe("ruler labels", () => {
  it("shows mm:ss, and frames below a second", () => {
    expect(fmtRulerLabel(0, 1)).toBe("00:00");
    expect(fmtRulerLabel(75, 5)).toBe("01:15");
    expect(fmtRulerLabel(2.5, 0.5)).toBe("15f");
    expect(fmtRulerLabel(3, 0.5)).toBe("00:03");
  });
});

describe("layout prefs", () => {
  it("clamps region sizes to their limits", () => {
    expect(clampSize(9999, LAYOUT_LIMITS.library.min, LAYOUT_LIMITS.library.max)).toBe(LAYOUT_LIMITS.library.max);
    const s = useLayoutPrefs.getState();
    s.setInspectorWidth(100);
    expect(useLayoutPrefs.getState().inspectorWidth).toBe(LAYOUT_LIMITS.inspector.min);
    s.setTimelineHeight(20);
    expect(useLayoutPrefs.getState().timelineHeight).toBe(LAYOUT_LIMITS.timeline.min);
    s.resetLayout();
    expect(useLayoutPrefs.getState().timelineHeight).toBeNull();
    expect(useLayoutPrefs.getState().libraryWidth).toBe(LAYOUT_LIMITS.library.def);
  });
});
