// Screens drawn without the tab bar: they have their own bottom action bar
// (ActionBar), which the floating tabs would cover. A new screen with an
// ActionBar goes here too; fullScreen.test.ts finds any that's missing.
const FULL_SCREEN = new Set(["create/ai-media", "create/photo-editor", "create/brainstorm", "create/auto-edit", "create/tool/[tool]", "create/utility/[tool]"]);

/** `segments` as useSegments() gives them: ["(tabs)", "create", "tool", "[tool]"]. */
export const hidesTabBar = (segments: readonly string[]) => FULL_SCREEN.has(segments.filter((s) => !s.startsWith("(")).join("/"));
