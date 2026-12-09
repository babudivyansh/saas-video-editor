import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { lastToolJob } from "@mocks/jobs";
import { mockLooks } from "@/test/mockServer";
import { makeWrapper } from "@/test/providers";
import { CaptionLooksScreen } from "../../you/CaptionLooksScreen";
import { UtilityScreen } from "../UtilityScreen";

// TOOL-T6 free utilities, CAP-005 caption looks.

const routes = {
  "create/utility/[tool]": UtilityScreen,
  "you/caption-looks": CaptionLooksScreen,
  "create/index": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  mockLooks.looks = [];
  mockLooks.limit = 3;
});

describe("Free utilities (TOOL-T6)", () => {
  it("compresses a video from Assets with the chosen options, free, and offers the result", async () => {
    await open("/create/utility/video-compressor");
    jest.useRealTimers(); // after the render: renderRouter turns fake timers on, the mock job waits on real ones
    expect((await screen.findAllByText("Free")).length).toBeGreaterThan(0);
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose a video/ }));
    await fireEvent.press((await screen.findAllByRole("radio", { name: /^Intro clip\.mp4/ }, { timeout: 8000 }))[0]!);
    await screen.findByText("Change", undefined, { timeout: 8000 }); // the length is read on a real timer too
    await fireEvent.press(screen.getByRole("button", { name: "Small" }));
    await fireEvent.press(screen.getByRole("button", { name: "720p" }));
    await fireEvent.press(screen.getAllByRole("button", { name: /Video compressor/ }).at(-1)!);
    expect(await screen.findByText("Done. Saved to Assets.", undefined, { timeout: 30000 })).toBeOnTheScreen();
    expect(lastToolJob()).toMatchObject({ type: "utility", tool: "video-compressor", quality: "high", resolution: "720p" });
    expect(screen.getByRole("button", { name: "Share" })).toBeOnTheScreen();
  }, 60000);

  it("says when the tool isn't in the app", async () => {
    await open("/create/utility/youtube-downloader");
    expect(await screen.findByText("This tool isn’t in the app")).toBeOnTheScreen();
  });
});

describe("Caption looks (CAP-005)", () => {
  it("saves a look with a template, colours and size, then edits and deletes it", async () => {
    jest.useRealTimers();
    await open("/you/caption-looks");
    expect(await screen.findByText("No looks yet")).toBeOnTheScreen();
    await press(/New look/);
    await fireEvent.changeText(await screen.findByLabelText("Name"), "Podcast yellow");
    await fireEvent.press(screen.getByRole("radio", { name: "Highlight colour #FFD60A" }));
    await fireEvent.press(screen.getByRole("button", { name: "UPPER" }));
    await act(async () => press("Save look"));
    await waitFor(() => expect(mockLooks.looks).toHaveLength(1));
    expect(mockLooks.looks[0]).toMatchObject({ name: "Podcast yellow", baseTemplateId: "clean", style: { accent: "#FFD60A", case: "upper" } });
    expect(await screen.findByText("Podcast yellow")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: /^Podcast yellow/ }));
    await fireEvent(screen.getByRole("switch", { name: "Default look" }), "valueChange", true);
    await act(async () => press("Save look"));
    await waitFor(() => expect(mockLooks.looks[0]).toMatchObject({ isDefault: true }));

    await fireEvent.press(await screen.findByRole("button", { name: /^Podcast yellow/ }));
    await press("Delete look");
    await fireEvent.press(await screen.findByRole("button", { name: "Delete look" }));
    await waitFor(() => expect(mockLooks.looks).toHaveLength(0));
  }, 30000);

  it("stops at the plan's limit", async () => {
    mockLooks.limit = 1;
    mockLooks.looks = [{ id: "look_1", name: "Only", baseTemplateId: "clean", style: {}, isDefault: false, updatedAt: "2026-12-09T10:00:00.000Z" }];
    await open("/you/caption-looks");
    expect(await screen.findByRole("button", { name: /Your plan keeps 1/ })).toBeDisabled();
  });
});
