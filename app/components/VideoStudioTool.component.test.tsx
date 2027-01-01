// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ClipView } from "@/lib/video-studio/view";

const auth = { user: { id: "u1", credits: 100 } as { id: string; credits: number } | null, token: "t", isLoading: false, openAuthModal: vi.fn(), refreshUser: vi.fn(async () => {}) };
vi.mock("./AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/app/components/AuthContext", () => ({ useAuth: () => auth }));
const openPlans = vi.fn();
vi.mock("./billing/BillingOverlayContext", () => ({ useOpenPlans: () => openPlans }));
vi.mock("@/app/components/assets/AssetPicker", () => ({ AssetPicker: ({ open, onSelect }: { open: boolean; onSelect: (a: object) => void }) => (open ? <button onClick={() => onSelect({ id: "img1", url: "https://x/i.png", name: "photo.png" })}>pick photo</button> : null) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));

const { default: VideoStudioTool } = await import("./VideoStudioTool");

const clip = (o: Partial<ClipView> = {}): ClipView => ({
  id: "c1", batchId: "b", stage: "creating", kind: "text", seconds: 5, credits: 6, createdAt: "2027-01-01T00:00:00.000Z", url: null, thumbnailUrl: null, assetId: null, storageFull: false, message: null, draft: null,
  settings: { modelId: "grok-imagine-1.5-lite", prompt: "A cat surfing", seconds: 5, quality: "720p", aspect: "9:16", sound: true, startAssetId: null, endAssetId: null }, ...o,
});
type Reply = { status?: number; body: object };
let replies: Record<string, (init?: RequestInit) => Reply>;
const posts: Record<string, unknown>[] = [];
beforeEach(() => {
  vi.clearAllMocks(); posts.length = 0; sessionStorage.clear();
  auth.user = { id: "u1", credits: 100 };
  replies = {
    "GET /api/tools/video-studio": () => ({ body: { tier: "free", runningLimit: 1, unavailable: [], headlineCredits: {} } }),
    "GET /api/tools/video-studio/history": () => ({ body: { clips: [], nextCursor: null } }),
    "POST /api/tools/video-studio": () => ({ status: 202, body: { clips: [clip()] } }),
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "POST") posts.push(JSON.parse(String(init!.body)));
    const r = replies[`${method} ${String(url).split("?")[0]}`]?.(init) ?? { status: 404, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const open = async () => { render(<VideoStudioTool />); await waitFor(() => expect((screen.getByRole("button", { name: /^Generate/ }) as HTMLButtonElement).disabled).toBe(false)); };
const write = (text = "A cat surfing") => fireEvent.change(screen.getByLabelText("Describe your video"), { target: { value: text } });
const press = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));

describe("Video Studio page", () => {
  it("shows the price for what is chosen, and sends exactly that", async () => {
    await open();
    write();
    expect(screen.getByRole("button", { name: "Generate · 6 credits" })).toBeTruthy();
    press("10 s");
    fireEvent.click(within(screen.getByRole("group", { name: "Number of clips" })).getByRole("button", { name: "2" }));
    press("Generate · 24 credits");
    await waitFor(() => expect(screen.getByText("Creating your clip")).toBeTruthy());
    expect(posts[0]).toMatchObject({ modelId: "grok-imagine-1.5-lite", prompt: "A cat surfing", seconds: 10, count: 2, expectedCredits: 24, quality: "720p", aspect: "9:16", sound: true });
  });
  it("hides the shape when the start image sets it, and adds the image's cost", async () => {
    await open();
    press("Add a start image");
    press("pick photo");
    expect(screen.getByText(/follows the shape of your start image/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add an end image" })).toBeNull();
    write();
    press("Generate · 7 credits");
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ startAssetId: "img1" });
    expect(posts[0]).not.toHaveProperty("aspect");
  });
  it("opens plans for a locked model instead of choosing it", async () => {
    await open();
    press(/^Model/);
    press(/Kling 4.5 Preview/);
    expect(openPlans).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Model Grok/ })).toBeTruthy();
  });
  it("says what is missing and offers a clip the balance covers", async () => {
    auth.user = { id: "u1", credits: 4 };
    await open();
    write();
    expect(screen.getByText("This needs 6 credits and you have 4.")).toBeTruthy();
    press(/^Use Grok Imagine 1.5 Lite at 480p/);
    press("Generate · 4 credits");
    await waitFor(() => expect(posts[0]).toMatchObject({ quality: "480p", expectedCredits: 4 }));
  });
  it("reuses the same key after a dropped connection, and a new one after an answer", async () => {
    await open();
    write();
    replies["POST /api/tools/video-studio"] = () => { throw new TypeError("network"); };
    press(/^Generate/);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("won't be charged twice"));
    replies["POST /api/tools/video-studio"] = () => ({ status: 202, body: { clips: [clip()] } });
    press(/^Generate/);
    await waitFor(() => expect(posts).toHaveLength(2));
    await waitFor(() => expect((screen.getByRole("button", { name: /^Generate/ }) as HTMLButtonElement).disabled).toBe(false));
    press(/^Generate/);
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(posts[1].idempotencyKey).toBe(posts[0].idempotencyKey);
    expect(posts[2].idempotencyKey).not.toBe(posts[0].idempotencyKey);
  });
  it("asks a signed-out visitor to sign in and keeps what they wrote", async () => {
    auth.user = null;
    await open();
    write("A dog surfing");
    press(/^Generate/);
    expect(auth.openAuthModal).toHaveBeenCalled();
    expect(posts).toHaveLength(0);
    cleanup();
    auth.user = { id: "u1", credits: 10 };
    await open();
    expect((screen.getByLabelText("Describe your video") as HTMLTextAreaElement).value).toBe("A dog surfing");
  });
  it("picks up a running clip after a reload and shows it when it's done", async () => {
    replies["GET /api/tools/video-studio/history"] = () => ({ body: { clips: [clip()], nextCursor: null } });
    replies["GET /api/tools/video-studio/jobs"] = () => ({ body: { clips: [clip({ stage: "done", url: "https://x/v.mp4", assetId: "a1" })] } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    await waitFor(() => expect(screen.getByText("Creating your clip")).toBeTruthy());
    await act(async () => { await vi.advanceTimersByTimeAsync(4500); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Download" })).toBeTruthy());
    expect(screen.getByText("1 clip ready.")).toBeTruthy();
    expect(auth.refreshUser).toHaveBeenCalled();
  });
  it("explains a failed clip and loads its settings again", async () => {
    replies["GET /api/tools/video-studio/history"] = () => ({ body: { clips: [clip({ stage: "failed", message: "This clip didn't work. Your credits are back. Try again.", seconds: 10, settings: { ...clip().settings, prompt: "An owl", seconds: 10 } })], nextCursor: null } });
    await open();
    await waitFor(() => expect(screen.getByText(/didn't work/)).toBeTruthy());
    press("Try again");
    await waitFor(() => expect((screen.getByLabelText("Describe your video") as HTMLTextAreaElement).value).toBe("An owl"));
    expect(screen.getByRole("button", { name: "Generate · 12 credits" })).toBeTruthy();
  });
  it("says so when the tool isn't open to this user", async () => {
    replies["GET /api/tools/video-studio"] = () => ({ status: 404, body: {} });
    render(<VideoStudioTool />);
    await waitFor(() => expect(screen.getByText("Video Studio isn't available yet")).toBeTruthy());
  });
});
