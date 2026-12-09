import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import * as Clipboard from "expo-clipboard";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { lastToolJob } from "@mocks/jobs";
import { eventsSent, mockBrainstorm } from "@/test/mockServer";
import { makeWrapper } from "@/test/providers";
import { useComposerSeed } from "../../social/queries";
import { BrainstormScreen } from "../BrainstormScreen";
import { PhotoEditorScreen } from "../PhotoEditorScreen";

// TOOL-T2 Photo Editor, TOOL-T3 Brainstormer, and their ANL-T2 events.

const routes = {
  "create/photo-editor": PhotoEditorScreen,
  "create/brainstorm": BrainstormScreen,
  composer: () => null,
  "create/index": () => null,
  "projects/assets/ai-assets": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  eventsSent.length = 0;
  mockBrainstorm.asked.length = 0;
  mockBrainstorm.capped = false;
});

describe("AI Photo Editor", () => {
  const pickPhoto = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose an image/ }));
    await fireEvent.press((await screen.findAllByRole("radio", { name: /^A photographer on a misty/ }))[0]!);
  };

  it("edits by description with the Auto model, then shows before and after", async () => {
    jest.useRealTimers();
    await open("/create/photo-editor");
    await pickPhoto();
    expect(screen.getByRole("button", { name: /Edit photo/ })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Describe the change"), "Make the sky golden");
    expect(screen.getByText("2 credits")).toBeOnTheScreen();
    await act(async () => press(/Edit photo/));
    expect(await screen.findByText("Edited. Saved to AI Assets.", undefined, { timeout: 10000 })).toBeOnTheScreen();
    expect(lastToolJob()).toMatchObject({ type: "photo-edit", action: "edit", assetId: "ai1", prompt: "Make the sky golden" });
    expect(screen.getByLabelText("Edited photo")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Report" })).toBeOnTheScreen();
    await waitFor(() => expect(eventsSent).toContain("tool_run.photo-edit"));
  }, 20000);

  it("runs a quick preset at its own price, without a prompt", async () => {
    jest.useRealTimers();
    await open("/create/photo-editor");
    await pickPhoto();
    await fireEvent.press(screen.getByRole("button", { name: "Remove background" }));
    expect(screen.getByText("1 credit")).toBeOnTheScreen();
    // The action bar now says what it will do.
    await fireEvent.press(screen.getAllByRole("button", { name: /Remove background/ }).at(-1)!);
    await screen.findByText("Edited. Saved to AI Assets.", undefined, { timeout: 10000 });
    expect(lastToolJob()).toMatchObject({ type: "photo-edit", action: "remove-bg" });
    expect(lastToolJob()).not.toHaveProperty("prompt");
  }, 20000);
});

describe("AI Brainstormer", () => {
  it("brings ideas for a topic, copies one, and takes one into the Composer", async () => {
    const r = await open("/create/brainstorm");
    expect(screen.getByRole("button", { name: /Get ideas/ })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Topic"), "Fitness for office workers");
    await fireEvent.press(screen.getByRole("button", { name: "Reels" }));
    await fireEvent.press(screen.getByRole("button", { name: "Funny" }));
    await act(async () => press(/Get ideas/));
    expect(await screen.findByText("The 4-minute desk workout nobody will notice")).toBeOnTheScreen();
    expect(mockBrainstorm.asked[0]).toEqual({ topic: "Fitness for office workers", videoType: "Instagram Reels", tone: "Funny" });
    await act(async () => press(/^Copy “The 4-minute/));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("The 4-minute desk workout nobody will notice\n\nOpen on the boss walking past; show each move in 20 seconds.");
    await press(/^Use “Stairs vs gym/);
    await waitFor(() => expect(r.getPathname()).toBe("/composer"));
    expect(useComposerSeed.getState().caption).toMatch(/^Stairs vs gym: a month of both/);
    await waitFor(() => expect(eventsSent).toContain("tool_run.brainstorm"));
  });

  it("says when the day's free ideas are used up", async () => {
    mockBrainstorm.capped = true;
    await open("/create/brainstorm");
    await fireEvent.changeText(screen.getByLabelText("Topic"), "Hooks");
    await act(async () => press(/Get ideas/));
    expect(await screen.findByText("That's today's brainstorms. Come back tomorrow.")).toBeOnTheScreen();
  });
});

