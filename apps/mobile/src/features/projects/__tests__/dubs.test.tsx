import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import { layoutsAsked, mockDubs } from "@/test/mockServer";
import { makeWrapper } from "@/test/providers";
import { ProjectScreen } from "../ProjectScreen";

// TOOL-T1: dub a clip from its sheet; the dub shows under the clip.

const routes = { "projects/[projectId]": ProjectScreen, "projects/index": () => null };
const open = async () => renderRouter(routes, { initialUrl: "/projects/founders-pod-ep-42", wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));
const openClip = async () => {
  await open();
  await fireEvent.press(await screen.findByRole("button", { name: /^The exact cold-email script/ }));
  await screen.findByRole("button", { name: "Dub" });
};

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  mockDubs.clear();
});

describe("Dub a clip", () => {
  it("dubs into a language, with the price, and lists the dub under the clip", async () => {
    await openClip();
    await press("Dub");
    expect(await screen.findByText(/20 AI credits for this clip \(20 a minute\)/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Pick a language" })).toBeDisabled();
    await fireEvent.press(screen.getByRole("radio", { name: /^Hindi/ }));
    await act(async () => press("Dub into Hindi"));
    expect(await screen.findByText("Dubbing into Hindi. It takes a few minutes.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Status: Dubbing")).toBeOnTheScreen();
    // A language already dubbing can't be picked again.
    expect(screen.getByRole("radio", { name: /^Hindi/ })).toBeDisabled();
  });

  it("offers save and share for a finished dub, under the clip", async () => {
    await openClip();
    await press("Dub");
    await fireEvent.press(await screen.findByRole("radio", { name: /^Spanish/ }));
    await act(async () => press("Dub into Spanish"));
    await screen.findByText("Dubbing into Spanish. It takes a few minutes.");
    for (const list of mockDubs.values()) list[0] = { ...list[0]!, status: "ready", videoUrl: "https://cdn.test/dub-es.mp4" };
    // Back on the clip sheet, the ready dub can be saved or shared.
    await fireEvent(screen.getByText("Dub this clip"), "onRequestClose");
    await waitFor(() => expect(screen.getByRole("button", { name: "Share the Spanish dub" })).toBeOnTheScreen(), { timeout: 15000 });
    expect(screen.getByRole("button", { name: "Save the Spanish dub" })).toBeOnTheScreen();
  }, 30000);

  it("shows the Pro gate on a Free account", async () => {
    setMockScenario("account", "empty");
    await openClip();
    await press("Dub");
    expect(await screen.findByText("Dubbing is on Pro and up")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /^Dub into/ })).toBeNull();
  });
});

describe("Clip layout (AUTO-T5)", () => {
  it("re-renders a clip in another layout", async () => {
    layoutsAsked.length = 0;
    await openClip();
    await press("Layout");
    expect(await screen.findByText(/Free, up to 10 times a clip a day/)).toBeOnTheScreen();
    jest.useRealTimers(); // the clip fixture waits on a real timer
    await fireEvent.press(screen.getByRole("radio", { name: /^Split/ }));
    expect(await screen.findByText("Re-rendering as “Split”.")).toBeOnTheScreen();
    expect(layoutsAsked[0]).toMatchObject({ layout: "split" });
  });
});
