import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { hidesTabBar } from "../fullScreen";

const SRC = join(__dirname, "../..");
const ROUTES = join(SRC, "app/(tabs)");

/** Every tab route, with the screen file it shows. */
const routes = (readdirSync(ROUTES, { recursive: true }) as string[])
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => f.endsWith(".tsx") && !f.endsWith("_layout.tsx"))
  .map((f) => {
    const feature = /@\/(features\/[^"]+)/.exec(readFileSync(join(ROUTES, f), "utf8"))?.[1];
    return { path: f.replace(/(\/?index)?\.tsx$/, ""), source: feature ? readFileSync(join(SRC, `${feature}.tsx`), "utf8") : "" };
  });

describe("the tab bar stays off screens with their own action bar", () => {
  it("finds the routes", () => expect(routes.length).toBeGreaterThan(30));

  // The photo editor, brainstormer, Auto Edit and file tools shipped with the
  // tabs on top of their button (found on 2026-12-14).
  it.each(routes.map((r) => [r.path, r.source] as const))("%s", (path, source) => {
    expect(hidesTabBar(["(tabs)", ...path.split("/")])).toBe(source.includes("<ActionBar"));
  });
});
