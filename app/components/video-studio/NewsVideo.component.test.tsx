// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ProjectView, SceneView } from "@/lib/video-studio/projects";

const auth = { user: { id: "u1", credits: 200 }, token: "t", isLoading: false, openAuthModal: vi.fn(), refreshUser: vi.fn(async () => {}) };
vi.mock("@/app/components/AuthContext", () => ({ useAuth: () => auth }));
const openPlans = vi.fn();
vi.mock("@/app/components/billing/BillingOverlayContext", () => ({ useOpenPlans: () => openPlans }));
vi.mock("@/app/components/assets/AssetPicker", () => ({ AssetPicker: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/components/ui/Toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
const voice = { slug: "asha", label: "Asha", description: null, gender: "female", age: "adult", accent: null, locale: null, languages: ["en", "hi"], category: "starter", useCase: null, free: true, creditMultiplier: 1, previewUrl: null };
vi.mock("@/app/components/voices/useVoiceCatalog", () => ({ useVoiceCatalog: () => ({ voices: [voice, { ...voice, slug: "mine", label: "My clone", category: "cloned" }] }) }));
const { NewsVideo } = await import("./NewsVideo");

const scene = (i: number, o: Partial<SceneView> = {}): SceneView => ({ id: `s${i}`, seconds: 5, prompt: `Idea ${i}`, assetId: null, clip: null, active: null, problem: null, asset: null, ...o });
const news = { language: "en" as const, facts: "A bridge opened.", source: "City press note", headline: "New bridge opens", script: "A new bridge opened today.", voice: "asha", sensitive: false, approved: false, voiceReady: false };
const project = (o: Partial<ProjectView> = {}): ProjectView => ({
  id: "n1", type: "news", title: news.headline, targetSeconds: 30, stage: "draft", outdated: false, result: null, message: null, createdAt: "2027-01-01T00:00:00.000Z",
  settings: { idea: "x", way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: false, chain: false }, scenes: [0, 1, 2, 3, 4, 5].map((i) => scene(i)), news, ...o,
} as ProjectView);

let first: ProjectView;
const calls: { at: string; body: Record<string, unknown> }[] = [];
const api = vi.fn(async (path: string, init?: RequestInit) => {
  const at = `${init?.method ?? "GET"} ${path}`, body = init?.body ? JSON.parse(String(init.body)) : {};
  calls.push({ at, body });
  if (at === "GET /projects") return { ok: true, status: 200, data: { projects: [{ id: "x", type: "long", title: "A long one", targetSeconds: 30, status: "draft", createdAt: "2027-01-01T00:00:00.000Z" }] } };
  if (at === "PATCH /projects/n1") return { ok: true, status: 200, data: { project: project({ scenes: first.scenes, news: { ...first.news!, ...body.news } }) } };
  return { ok: true, status: 201, data: { project: at.endsWith("/make") ? project({ stage: "making" }) : first } };
});
beforeEach(() => { vi.clearAllMocks(); calls.length = 0; first = project(); window.scrollTo = vi.fn() as never; });
afterEach(cleanup);
const press = (name: RegExp | string) => fireEvent.click(screen.getByRole("button", { name }));
const makeButton = () => screen.getByRole("button", { name: /^Make the voice/ }) as HTMLButtonElement;
const tick = () => fireEvent.click(screen.getByRole("checkbox", { name: /I checked this script/ }));
const begin = async () => {
  render(<NewsVideo api={api as never} tier="creator" prices={{}} unavailable={[]} paused={false} modeSwitch={null} onSignIn={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("The facts"), { target: { value: news.facts } });
  fireEvent.change(screen.getByLabelText("Source"), { target: { value: news.source } });
  press("Write the script");
  await screen.findByRole("list", { name: "Shots" });
};

describe("News video", () => {
  it("needs a source before it writes anything, and leaves long videos out of its list", async () => {
    render(<NewsVideo api={api as never} tier="creator" prices={{}} unavailable={[]} paused={false} modeSwitch={null} onSignIn={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("The facts"), { target: { value: news.facts } });
    press("Write the script");
    expect(screen.getByRole("alert").textContent).toContain("Name the source");
    expect(calls.some((c) => c.at === "POST /projects")).toBe(false);
    expect(screen.queryByText("A long one")).toBeNull();
  });
  it("makes nothing until the script is approved, and any edit needs a new approval", async () => {
    await begin();
    expect(makeButton().disabled).toBe(true);
    tick();
    expect(makeButton().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Script"), { target: { value: "A new bridge opened this morning." } });
    expect(makeButton().disabled).toBe(true);
    tick();
    fireEvent.click(makeButton());
    await waitFor(() => expect(calls.some((c) => c.at === "POST /projects/n1/make")).toBe(true));
    const order = calls.map((c) => c.at);
    expect(order.indexOf("PATCH /projects/n1")).toBeLessThan(order.indexOf("POST /projects/n1/make"));
    expect(calls.find((c) => c.at === "POST /projects/n1/make")!.body).toMatchObject({ approved: true });
  });
  it("blocks AI pictures on a sensitive topic, and offers no way back to them", async () => {
    first = project({ news: { ...news, sensitive: true } });
    await begin();
    tick();
    expect(makeButton().disabled).toBe(true);
    for (const card of within(screen.getByRole("list", { name: "Shots" })).getAllByRole("listitem")) fireEvent.click(within(card).getByRole("button", { name: "Plain card" }));
    expect(screen.queryByRole("button", { name: "Use AI" })).toBeNull();
    expect((screen.getByRole("button", { name: /^Make the voice ·/ }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("offers no cloned voices", async () => {
    await begin();
    expect(within(screen.getByLabelText("Voice")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Asha"]);
  });
  it("counts words and stops a script that won't fit", async () => {
    await begin();
    fireEvent.change(screen.getByLabelText("Script"), { target: { value: "word ".repeat(90) } });
    expect(screen.getByText("90 of 85 words")).toBeTruthy();
    expect(screen.getByText("Cut the script to 85 words.")).toBeTruthy();
  });
});
