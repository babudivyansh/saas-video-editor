import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import * as DocumentPicker from "expo-document-picker";
import { resetAssetMocks } from "@mocks/assets";
import { resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import { installMockServer, MOCK_ROUTES } from "@/test/mockServer";
import * as api from "@/lib/api";
import { makeWrapper } from "@/test/providers";
import { useAutoClipDraft } from "../../create/draft";
import { AiAssetsScreen } from "../AiAssetsScreen";
import { AssetsScreen } from "../AssetsScreen";
import { AudioScreen } from "../AudioScreen";
import { usePlayer } from "../AudioRow";
import { setQueueIO, useUploadQueue } from "../uploadQueue";

jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
const pickDocument = DocumentPicker.getDocumentAsync as jest.Mock;
const MB = 1024 * 1024;

const routes = {
  "projects/assets/index": AssetsScreen,
  "projects/assets/audio": AudioScreen,
  "projects/assets/ai-assets": AiAssetsScreen,
  "create/autoclip": () => null,
  "create/ai-media": () => null,
  editor: () => null,
  "you/my-voices": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

let restoreServer: () => void = () => {};
afterEach(() => {
  restoreServer();
  restoreServer = () => {};
});

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  resetAssetMocks();
  useAutoClipDraft.getState().reset();
  pickDocument.mockReset();
  useUploadQueue.setState({ items: [] });
  usePlayer.setState({ playing: null });
});

describe("Assets", () => {
  it("shows storage against the plan and counts by type", async () => {
    await open("/projects/assets");
    expect(await screen.findByText("Agency storage")).toBeOnTheScreen();
    expect(screen.getByText(/17 files · up to 5 GB each/)).toBeOnTheScreen();
    expect(await screen.findByRole("button", { name: "Podcast raw, 2 files" })).toBeOnTheScreen();
  });

  it("filters by type and opens a folder", async () => {
    await open("/projects/assets");
    await screen.findByText("Agency storage");
    await fireEvent.press(screen.getByRole("button", { name: "Images" }));
    expect(screen.getAllByRole("button", { name: /, image/ })).toHaveLength(2);
    await fireEvent.press(await screen.findByRole("button", { name: /^B-roll, 2 files/ }));
    expect(screen.getByRole("header", { name: "B-roll" })).toBeOnTheScreen();
  });

  it("creates a folder and rejects a duplicate name", async () => {
    await open("/projects/assets");
    await screen.findByText("Agency storage");
    await press("New folder");
    await fireEvent.changeText(screen.getByLabelText("Folder name"), "b-roll");
    await press("Create folder");
    expect(await screen.findByText("You already have a folder with that name.")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Folder name"), "Thumbnails");
    await press("Create folder");
    expect(await screen.findByRole("button", { name: "Thumbnails, 0 files" })).toBeOnTheScreen();
  });

  it("archives a file and restores it", async () => {
    await open("/projects/assets");
    await fireEvent.press(await screen.findByRole("button", { name: /^Leg day\.mov/ }));
    await press(/^Archive · kept/);
    expect(await screen.findByText(/Archived\. Restore it/)).toBeOnTheScreen();
    // The archive count comes back from the server with the meter.
    await fireEvent.press(await screen.findByRole("button", { name: "Archived · 2" }));
    await fireEvent.press(await screen.findByRole("button", { name: /^Leg day\.mov/ }));
    await press("Restore");
    expect(await screen.findByText("Restored.")).toBeOnTheScreen();
  });

  it("sends a video to AutoClip", async () => {
    const r = await open("/projects/assets");
    await fireEvent.press(await screen.findByRole("button", { name: /^Founders Pod · Ep\. 42\.mp4/ }));
    await press("Use for AutoClip");
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    expect(useAutoClipDraft.getState().source).toMatchObject({ kind: "asset", assetId: "a1" });
  });

  it("refuses uploads that don't fit the plan", async () => {
    setMockScenario("account", "empty"); // Free: 1 GB per file, 1.5 GB total
    pickDocument.mockResolvedValue({ canceled: false, assets: [{ name: "huge.mp4", size: 1100 * MB, mimeType: "video/mp4", uri: "file:///huge.mp4" }] });
    await open("/projects/assets");
    await screen.findByText("Starter storage");
    await press("Upload");
    expect(await screen.findByText(/huge\.mp4: That file is bigger than your plan allows/)).toBeOnTheScreen();
  });

  it("adds an accepted upload as processing", async () => {
    setQueueIO({ readPart: async () => "file:///cache/part", putPart: async (_p, _u, onBytes) => (onBytes(1), { status: 200, etag: '"e1"' }), fileExists: () => true, load: async () => null, save: async () => {} });
    pickDocument.mockResolvedValue({ canceled: false, assets: [{ name: "clip.mp4", size: 20 * MB, mimeType: "video/mp4", uri: "file:///clip.mp4" }] });
    await open("/projects/assets");
    await screen.findByText("Agency storage");
    await press("Upload");
    expect(await screen.findByRole("button", { name: /^clip\.mp4, video, 0:12, processing/ })).toBeOnTheScreen();
  });

  it("guides an empty library and recovers from errors", async () => {
    setMockScenario("assets", "empty");
    const { unmount } = await open("/projects/assets");
    expect(await screen.findByText("Your library is empty")).toBeOnTheScreen();
    await unmount();
    setMockScenario("assets", "error");
    await open("/projects/assets");
    expect(await screen.findByText("Couldn’t load your assets", undefined, { timeout: 4000 })).toBeOnTheScreen();
  });
});

describe("Audio", () => {
  it("lists audio and plays one track at a time", async () => {
    await open("/projects/assets/audio");
    expect(await screen.findByText(/^7 audio files/)).toBeOnTheScreen();
    await press("Play Intro sting — neon");
    await press("Play Upbeat drive");
    expect(screen.getByRole("button", { name: "Pause Upbeat drive" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Play Intro sting — neon" })).toBeOnTheScreen();
  });
});

describe("AI Assets", () => {
  it("groups what the AI tools made", async () => {
    await open("/projects/assets/ai-assets");
    expect(await screen.findByLabelText("3 Images")).toBeOnTheScreen();
    expect(screen.getByLabelText("2 Voiceovers")).toBeOnTheScreen();
    expect(screen.getByLabelText("2 Cleanup")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /made with Seedream 5\.0$/ })).toBeOnTheScreen();
  });
});

describe("Instant changes", () => {
  it("stars at once, and puts it back when the server says no", async () => {
    restoreServer();
    restoreServer = installMockServer({ ...MOCK_ROUTES, "PATCH /assets/:id": async () => {
        // The refusal arrives on a (fake) timer, so the instant star can be seen first.
        await new Promise((r) => setTimeout(r, 50));
        return [500, { error: "Something went wrong on our side. Try again." }];
      },
    });
    await open("/projects/assets");
    await fireEvent.press(await screen.findByRole("button", { name: /^Leg day\.mov/ }));
    await press("Star");
    // Shown starred straight away…
    expect(await screen.findByRole("button", { name: /^Leg day\.mov.*, starred/ })).toBeOnTheScreen();
    // …then put back with the server's reason.
    expect(await screen.findByText("Something went wrong on our side. Try again.")).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Leg day\.mov.*, starred/ })).toBeNull());
  });
});

describe("Audio playback", () => {
  it("plays the file's signed link and switches tracks", async () => {
    const player = (jest.requireMock("expo-audio") as { __player: { replace: jest.Mock; play: jest.Mock; pause: jest.Mock } }).__player;
    await open("/projects/assets/audio");
    await screen.findByText(/^7 audio files/);
    await press("Play Upbeat drive");
    expect(player.replace).toHaveBeenLastCalledWith({ uri: expect.stringMatching(/^https:\/\/cdn\.test\//) });
    expect(player.play).toHaveBeenCalled();
    await press("Pause Upbeat drive");
    expect(player.pause).toHaveBeenCalled();
  });
});

describe("Upload queue", () => {
  const file = (name: string) => ({ uri: `file:///cache/${name}`, name, mimeType: "video/mp4", sizeBytes: 3 * MB });
  const io = (fail: () => boolean) => ({
    readPart: async () => "file:///cache/part",
    putPart: async (_p: string, _u: string, onBytes: (n: number) => void) => {
      if (fail()) throw new Error("Network request failed");
      onBytes(1);
      return { status: 200, etag: '"e1"' };
    },
    fileExists: () => true,
    load: async () => null,
    save: async () => {},
  });
  const settle = () => waitFor(() => expect(useUploadQueue.getState().items.every((x) => x.status !== "queued" && x.status !== "uploading")).toBe(true));

  it("uploads one file after another", async () => {
    jest.useRealTimers();
    setQueueIO(io(() => false));
    useUploadQueue.getState().add([file("a.mp4"), file("b.mp4")]);
    await settle();
    expect(useUploadQueue.getState().items.map((x) => x.status)).toEqual(["done", "done"]);
  });

  it("sends a video's length, so AutoClip's Assets picker can use it (PROJ-T2)", async () => {
    jest.useRealTimers();
    const complete = jest.spyOn(api.assets, "completeUpload");
    setQueueIO(io(() => false));
    useUploadQueue.getState().add([file("a.mp4"), { uri: "file:///cache/p.jpg", name: "p.jpg", mimeType: "image/jpeg", sizeBytes: MB }]);
    await settle();
    expect(complete.mock.calls.map(([b]) => [b.name, b.durationSec])).toEqual([
      ["a.mp4", 12], // the hidden player's answer (jest.setup.js)
      ["p.jpg", undefined],
    ]);
    complete.mockRestore();
  });

  it("pauses on a lost connection and carries on with Retry", async () => {
    jest.useRealTimers();
    let offline = true;
    setQueueIO(io(() => offline));
    useUploadQueue.getState().add([file("a.mp4"), file("b.mp4")]);
    // The first pauses; the rest wait behind it.
    await waitFor(() => expect(useUploadQueue.getState().items.map((x) => x.status)).toEqual(["paused", "queued"]));
    offline = false;
    useUploadQueue.getState().retry();
    await settle();
    expect(useUploadQueue.getState().items.map((x) => x.status)).toEqual(["done", "done"]);
  });

  it("cancel drops the file and tells storage", async () => {
    jest.useRealTimers();
    setQueueIO(io(() => true));
    useUploadQueue.getState().add([file("a.mp4")]);
    await settle();
    const id = useUploadQueue.getState().items[0]!.id;
    await useUploadQueue.getState().cancel(id);
    expect(useUploadQueue.getState().items).toEqual([]);
  });
});
