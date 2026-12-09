import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { mockAutoEdit } from "@/test/mockServer";
import { makeWrapper } from "@/test/providers";
import { AutoEditResultScreen } from "../AutoEditResultScreen";
import { AutoEditScreen } from "../AutoEditScreen";

// TOOL-T4: pick a take from Assets, pick a style, make it, follow it, open it.

const routes = {
  "create/auto-edit/index": AutoEditScreen,
  "create/auto-edit/[projectId]": AutoEditResultScreen,
  "create/index": () => null,
  editor: () => null,
};
const open = async (url = "/create/auto-edit") => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  mockAutoEdit.live = true;
  mockAutoEdit.started.length = 0;
  mockAutoEdit.polls = 0;
});

describe("Auto Edit", () => {
  it("is coming soon until the web launches it", async () => {
    mockAutoEdit.live = false;
    await open();
    expect(await screen.findByText("Auto Edit is coming soon")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /Next: style/ })).toBeNull();
  });

  it("makes an edit from a take in Assets, with the chosen style", async () => {
    const r = await open();
    expect(await screen.findByText(/Step 1 of 2/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /Next: style/ })).toBeDisabled();
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose a video/ }));
    await fireEvent.press((await screen.findAllByRole("radio", { name: /^Intro clip\.mp4/ }))[0]!);
    await waitFor(() => expect(screen.getByRole("button", { name: /Next: style/ })).toBeEnabled());
    expect(screen.getByText("1 Clip Minute + 5 credits")).toBeOnTheScreen();
    await press(/Next: style/);
    expect(await screen.findByText(/Step 2 of 2/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: /^Story Time/ }));
    await fireEvent.press(screen.getByRole("button", { name: "Fast" }));
    await fireEvent(screen.getByRole("switch", { name: "Music, ducked under speech" }), "valueChange", false);
    await fireEvent.changeText(screen.getByLabelText("Notes for the edit"), "Start with the summit shot.");
    await act(async () => press(/Make my video/));
    await waitFor(() => expect(r.getPathname()).toBe("/create/auto-edit/ae_1"));
    expect(mockAutoEdit.started[0]).toMatchObject({ templateId: "story-time", pace: "fast", format: "short", layers: { music: false }, instructions: "Start with the summit shot.", idempotencyKey: expect.stringMatching(/^m-/) });
  });

  it("follows the edit, then offers it to save, share or open in the editor", async () => {
    const r = await open("/create/auto-edit/ae_7");
    expect(await screen.findByText("Rendering your video…")).toBeOnTheScreen();
    expect(screen.getByText(/Quick draft/)).toBeOnTheScreen();
    expect(await screen.findByRole("button", { name: "Open in editor" }, { timeout: 10000 })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Share" })).toBeOnTheScreen();
    await press("Open in editor");
    await waitFor(() => expect(r.getPathname()).toBe("/editor"));
    expect(r.getSearchParams()).toMatchObject({ projectId: "ae_7" });
  }, 20000);
});
