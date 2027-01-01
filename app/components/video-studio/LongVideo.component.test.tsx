// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ProjectView, SceneView } from "@/lib/video-studio/projects";
import type { ClipView } from "@/lib/video-studio/view";

const auth = { user: { id: "u1", credits: 200 } as { id: string; credits: number } | null, token: "t", isLoading: false, openAuthModal: vi.fn(), refreshUser: vi.fn(async () => {}) };
vi.mock("@/app/components/AuthContext", () => ({ useAuth: () => auth }));
const openPlans = vi.fn();
vi.mock("@/app/components/billing/BillingOverlayContext", () => ({ useOpenPlans: () => openPlans }));
vi.mock("@/app/components/assets/AssetPicker", () => ({ AssetPicker: ({ open, onSelect }: { open: boolean; onSelect: (a: object) => void }) => (open ? <button onClick={() => onSelect({ id: "img1", url: "https://x/i.png", name: "photo.png" })}>pick photo</button> : null) }));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/app/components/ui/Toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
const { LongVideo } = await import("./LongVideo");

const clip = (id: string, seconds = 15): ClipView => ({
  id, batchId: "b", stage: "done", kind: "text", seconds, credits: 18, createdAt: "2027-01-01T00:00:00.000Z", url: "https://x/c.mp4", thumbnailUrl: null, assetId: "a1", storageFull: false, message: null, draft: null, hasLastFrame: true,
  settings: { modelId: "grok-imagine-1.5-lite", prompt: "x", seconds, quality: "720p", aspect: "9:16", sound: true, startAssetId: null, endAssetId: null },
} as ClipView);
const scene = (id: string, o: Partial<SceneView> = {}): SceneView => ({ id, seconds: 15, prompt: `Words of ${id}`, assetId: null, clip: null, active: null, problem: null, asset: null, ...o });
const project = (o: Partial<ProjectView> = {}): ProjectView => ({
  id: "p1", type: "long", title: "A day at a bakery", targetSeconds: 30, stage: "draft", outdated: false, result: null, message: null, createdAt: "2027-01-01T00:00:00.000Z",
  settings: { idea: "A day at a bakery", way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: true, chain: false }, scenes: [scene("one"), scene("two")], ...o,
} as ProjectView);

type Reply = { ok?: boolean; status?: number; data: object };
let replies: Record<string, (body: Record<string, unknown>) => Reply>;
const calls: { at: string; body: Record<string, unknown> }[] = [];
const api = vi.fn(async (path: string, init?: RequestInit) => {
  const at = `${init?.method ?? "GET"} ${path}`, body = init?.body ? JSON.parse(String(init.body)) : {};
  calls.push({ at, body });
  const r = replies[at]?.(body) ?? { ok: false, status: 404, data: {} };
  return { ok: r.ok ?? true, status: r.status ?? 200, data: r.data as Record<string, unknown> };
});
const sent = (at: string) => calls.filter((c) => c.at === at).map((c) => c.body);
beforeEach(() => {
  vi.clearAllMocks(); calls.length = 0; window.scrollTo = vi.fn() as never; window.history.replaceState(null, "", "/dashboard/tools/video-studio");
  auth.user = { id: "u1", credits: 200 };
  replies = { "GET /projects": () => ({ data: { projects: [] } }), "POST /projects": () => ({ status: 201, data: { project: project() } }) };
});
afterEach(cleanup);
const show = (tier: "free" | "creator" | "pro" = "creator") => render(<LongVideo api={api as never} tier={tier} prices={{}} unavailable={[]} paused={false} modeSwitch={null} onSignIn={auth.openAuthModal} />);
const press = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));
const begin = async () => { fireEvent.change(screen.getByLabelText("Your idea"), { target: { value: "A day at a bakery" } }); press("Write the scenes"); await screen.findByRole("list", { name: "Scenes" }); };

describe("Long video", () => {
  it("writes scenes for free, then makes them at the price shown", async () => {
    replies["POST /projects/p1/make"] = () => ({ status: 202, data: { project: project({ stage: "making", scenes: [scene("one", { active: { ...clip("j1"), stage: "creating" } as ClipView }), scene("two", { active: { ...clip("j2"), stage: "waiting" } as ClipView })] }) } });
    show();
    await begin();
    expect(sent("POST /projects")[0]).toMatchObject({ idea: "A day at a bakery", targetSeconds: 30, way: "joined" });
    const make = screen.getByRole("button", { name: /^Make 2 scenes/ });
    const credits = Number(/(\d+) credits/.exec(make.textContent!)![1]);
    fireEvent.click(make);
    await screen.findByText(/2 scenes being made/);
    expect(sent("POST /projects/p1/make")[0]).toMatchObject({ expectedCredits: credits });
  });
  it("won't make a video whose scenes don't add up, and says by how much", async () => {
    show();
    await begin();
    fireEvent.click(within(screen.getByRole("group", { name: "Length of scene 2" })).getByRole("button", { name: "10 s" }));
    expect(screen.getByText(/Add 5 seconds/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Make 2 scenes/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("saves an edited scene before making anything", async () => {
    replies["PATCH /projects/p1"] = (b) => ({ data: { project: project({ scenes: (b.scenes as SceneView[]).map((s) => scene(s.id, s)) }) } });
    replies["POST /projects/p1/make"] = () => ({ status: 202, data: { project: project({ stage: "making" }) } });
    show();
    await begin();
    fireEvent.change(screen.getByLabelText("What happens in scene 1"), { target: { value: "Bread in the oven" } });
    press(/^Make 2 scenes/);
    await waitFor(() => expect(sent("POST /projects/p1/make")).toHaveLength(1));
    const order = calls.map((c) => c.at);
    expect(order.indexOf("PATCH /projects/p1")).toBeLessThan(order.indexOf("POST /projects/p1/make"));
    expect((sent("PATCH /projects/p1")[0].scenes as SceneView[])[0].prompt).toBe("Bread in the oven");
  });
  it("makes the user's own photo free", async () => {
    show();
    await begin();
    fireEvent.click(within(screen.getByRole("listitem", { name: "Scene 1" })).getByRole("button", { name: "Use my photo or clip" }));
    press("pick photo");
    expect(screen.getByRole("button", { name: /^Make 1 scene ·/ })).toBeTruthy();
    expect(within(screen.getByRole("listitem", { name: "Scene 1" })).getByText("Free")).toBeTruthy();
  });
  it("opens from a notification, joins for free, and offers the finished video", async () => {
    window.history.replaceState(null, "", "/dashboard/tools/video-studio?video=p1");
    const scenes = [scene("one", { clip: clip("j1") }), scene("two", { clip: clip("j2") })];
    replies["GET /projects/p1"] = () => ({ data: { project: project({ stage: "ready", scenes }) } });
    replies["POST /projects/p1/join"] = () => ({ status: 202, data: { project: project({ stage: "done", scenes, result: { url: "https://x/v.mp4", assetId: "v1" } }) } });
    replies["POST /projects/p1/to-editor"] = () => ({ data: { editorProjectId: "e1" } });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Join the scenes · Free" }));
    await screen.findByRole("region", { name: "Finished video" });
    expect(window.location.search).toBe("");
    press("Open scenes in editor");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/editor?projectId=e1"));
  });
  it("asks for a higher plan instead of writing", async () => {
    show("free");
    fireEvent.change(screen.getByLabelText("Your idea"), { target: { value: "A bakery" } });
    press("Write the scenes");
    expect(openPlans).toHaveBeenCalled();
    expect(sent("POST /projects")).toHaveLength(0);
  });
  it("uses the same key after a dropped connection", async () => {
    show();
    await begin();
    replies["POST /projects/p1/make"] = () => { throw new TypeError("network"); };
    press(/^Make 2 scenes/);
    expect((await screen.findByRole("alert")).textContent).toContain("won't be charged twice");
    press(/^Make 2 scenes/);
    await waitFor(() => expect(sent("POST /projects/p1/make")).toHaveLength(2));
    const [a, b] = sent("POST /projects/p1/make");
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
  });
});
