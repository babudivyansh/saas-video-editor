import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { getAssets, resetAssetMocks } from "@mocks/assets";
import { holdToolJobs, lastToolJob } from "@mocks/jobs";
import { ApiError, resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import { installMockServer, MOCK_ROUTES } from "@/test/mockServer";
import { accountFixture, installFakeApi, videoAssetFixture } from "@/test/fakeApi";
import * as analytics from "@/lib/analytics";
import * as push from "@/lib/push";
import { makeWrapper } from "@/test/providers";
import { AIMediaScreen } from "../AIMediaScreen";
import { AutoClipScreen } from "../AutoClipScreen";
import { CreateHubScreen } from "../CreateHubScreen";
import { FacecamScreen } from "../FacecamScreen";
import { ToolScreen } from "../ToolScreen";
import { useAutoClipDraft } from "../draft";
import { setToolUploadIO } from "../toolUpload";
import { setUploadIO, useAutoClipUpload } from "../uploadStore";

jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
const pickDocument = DocumentPicker.getDocumentAsync as jest.Mock;
const pickImage = ImagePicker.launchImageLibraryAsync as jest.Mock;
const MB = 1024 * 1024;
const picked = (name: string, size: number, mimeType: string) => ({ canceled: false, assets: [{ name, size, mimeType, uri: `file:///${name}` }] });

const routes = {
  "create/index": CreateHubScreen,
  "create/autoclip": AutoClipScreen,
  "create/facecam": FacecamScreen,
  "create/ai-media": AIMediaScreen,
  "create/tool/[tool]": ToolScreen,
  "you/credits": () => null,
  "projects/[projectId]": () => null,
  "create/run/[jobId]": () => null,
  "home/recommended-tools": () => null,
  "projects/assets/ai-assets": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  useAutoClipDraft.getState().reset();
  useAutoClipUpload.getState().clear();
  pickDocument.mockReset();
});

describe("Create hub", () => {
  it("opens AutoClip on the chosen starting point", async () => {
    const r = await open("/create");
    await screen.findByText("1,000 min");
    await press("Paste link a video for AutoClip");
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    expect(r.getSearchParams()).toMatchObject({ start: "link" });
    expect(await screen.findByText("Paste a link")).toBeOnTheScreen();
  });

  it("opens the file tools on their own screen", async () => {
    const r = await open("/create");
    await press("Face swap, Pro");
    await waitFor(() => expect(r.getPathname()).toBe("/create/tool/face-swap"));
  });
});

describe("AutoClip", () => {
  // The real API client over a fake server: the account (plan + balances),
  // the videos in Assets, and POST /jobs.
  let server: ReturnType<typeof installFakeApi>;
  let jobAnswer: (b: Record<string, unknown>) => [number, unknown];
  const serve = (account = accountFixture()) => {
    server = installFakeApi({
      "GET /me": () => [200, account],
      "GET /assets": () => [200, { assets: [videoAssetFixture()], nextCursor: null, total: 1 }],
      "POST /jobs": (b) => jobAnswer(b),
      "POST /uploads": () => [200, { key: "k", uploadId: "u", partSizeBytes: 10 * MB, parts: [{ partNumber: 1, url: "https://s3.test/up?partNumber=1" }] }],
      "POST /uploads/complete": () => [200, videoAssetFixture({ id: "ast_up", name: "talk.mov", durationSec: null })],
    });
  };
  beforeEach(() => {
    jobAnswer = () => [202, { jobId: "run_p1" }];
    serve();
  });
  afterEach(() => server.restore());

  it("can't generate until a video is chosen", async () => {
    await open("/create/autoclip");
    const generate = await screen.findByRole("button", { name: "Generate clips" });
    expect(generate).toBeDisabled();
  });

  it("rejects unsupported links and YouTube (D3), and starts from a Vimeo one", async () => {
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Paste link/ }));
    expect(screen.getByText(/^Twitch, Vimeo, Loom, Google Drive or Dropbox\./)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Video link"), "https://tiktok.com/@a/video/1");
    await press("Use this link");
    expect(await screen.findByText(/Use a Twitch, Vimeo, Loom/)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Video link"), "https://youtu.be/abc123");
    await press("Use this link");
    expect(await screen.findByText("YouTube links aren't supported in the app yet. Upload the file instead.")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Video link"), "https://vimeo.com/123456");
    await press("Use this link");
    // The server measures a link when the run starts.
    expect(await screen.findByText("Length unknown · vimeo.com")).toBeOnTheScreen();
    await act(async () => press("Generate clips"));
    await waitFor(() => expect(r.getPathname()).toBe("/create/run/run_p1"));
    expect(server.to("POST", "/jobs")[0]!.body).toMatchObject({ type: "autoclip", source: { kind: "link", url: "https://vimeo.com/123456" }, allowCreditOverflow: false });
  });

  it("asks for notifications when the first run starts, not before (NOTIF-T1)", async () => {
    const ask = jest.spyOn(push, "registerForPush").mockResolvedValue("granted");
    await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Paste link/ }));
    expect(ask).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Video link"), "https://vimeo.com/123456");
    await press("Use this link");
    await screen.findByText("Length unknown · vimeo.com");
    expect(ask).not.toHaveBeenCalled();
    await act(async () => press("Generate clips"));
    await waitFor(() => expect(ask).toHaveBeenCalledWith({ ask: true }));
    ask.mockRestore();
  });

  it("follows the server's link hosts", async () => {
    serve(accountFixture({ linkHosts: ["youtu.be"] }));
    await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Paste link/ }));
    await fireEvent.changeText(screen.getByLabelText("Video link"), "https://youtu.be/abc123");
    await press("Use this link");
    expect(await screen.findByText("Length unknown · youtu.be")).toBeOnTheScreen();
  });

  it("starts a run from Assets and opens the project", async () => {
    const tracked = jest.spyOn(analytics, "track");
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: "From Assets. 1 video" }));
    await fireEvent.press(screen.getByRole("button", { name: /^Founders Pod · Ep. 42/ }));
    expect(screen.getByText("~59 min")).toBeOnTheScreen();
    await act(async () => press("Generate clips"));
    await waitFor(() => expect(r.getPathname()).toBe("/create/run/run_p1"));
    expect(server.to("POST", "/jobs")[0]!.body).toMatchObject({ source: { kind: "asset", assetId: "ast_1" }, settings: { clipCount: 8, aspectRatio: "9:16" } });
    expect(useAutoClipDraft.getState().source).toBeNull();
    // ANL-T2: where the video came from, the tap, and the start.
    expect(tracked.mock.calls.map(([e]) => e)).toEqual(["autoclip_source_assets", "autoclip_generate_tapped", "autoclip_started"]);
    tracked.mockRestore();
  });

  it("sends 4:5, the zoom style and AI B-roll (Agency) with the run", async () => {
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: "From Assets. 1 video" }));
    await fireEvent.press(screen.getByRole("button", { name: /^Founders Pod · Ep. 42/ }));
    await press("Ratio, 9:16. Tap to change");
    await fireEvent.press(screen.getByRole("radio", { name: /^4:5, Feed posts/ }));
    await press("Advanced. Reframe, zoom, speaker mode, silences");
    await fireEvent.press(screen.getByRole("tab", { name: "Smooth push" }));
    await fireEvent(screen.getByLabelText("AI video B-roll"), "valueChange", true);
    await act(async () => press("Generate clips"));
    await waitFor(() => expect(r.getPathname()).toBe("/create/run/run_p1"));
    expect(server.to("POST", "/jobs")[0]!.body).toMatchObject({ settings: { aspectRatio: "4:5", zoomStyle: "smooth", aiVideoBroll: true, facecamBox: null } });
  });

  it("hides AI video B-roll below Agency", async () => {
    server.restore();
    serve(accountFixture({ tier: "pro" }));
    await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Advanced/ }));
    expect(screen.getByRole("tab", { name: "Jump cut" })).toBeOnTheScreen();
    expect(screen.queryByLabelText("AI video B-roll")).toBeNull();
  });

  it("places the facecam box for a gaming layout and sends it", async () => {
    useAutoClipDraft.getState().setSource({ kind: "asset", assetId: "ast_1", title: "Stream", durationSec: 600 });
    useAutoClipDraft.getState().update({ speakerMode: "gaming" });
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Advanced/ }));
    await press("Facecam position, Found automatically. Tap to adjust");
    await waitFor(() => expect(r.getPathname()).toBe("/create/facecam"));
    await press("Top left");
    await press("Move right");
    await press("Bigger");
    await press("Use this position");
    expect(useAutoClipDraft.getState().settings.facecamBox).toEqual({ x: 0.04, y: 0.02, w: 0.26, h: 0.32 });
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    await act(async () => press("Generate clips"));
    await waitFor(() => expect(r.getPathname()).toBe("/create/run/run_p1"));
    expect(server.to("POST", "/jobs")[0]!.body).toMatchObject({ settings: { speakerMode: "gaming", facecamBox: { x: 0.04, y: 0.02, w: 0.26, h: 0.32 } } });
  });

  it("Auto-detect clears the facecam box", async () => {
    useAutoClipDraft.getState().update({ speakerMode: "gaming_pip", facecamBox: { x: 0.7, y: 0.7, w: 0.2, h: 0.2 } });
    await open("/create/facecam");
    expect(await screen.findByText(/webcam floats in a corner/)).toBeOnTheScreen();
    await press("Auto-detect");
    expect(screen.getByText("We’ll find your webcam automatically")).toBeOnTheScreen();
    await press("Use this position");
    expect(useAutoClipDraft.getState().settings.facecamBox).toBeNull();
  });

  it("offers to pay a known minutes shortfall in AI credits before sending anything", async () => {
    server.restore();
    serve(accountFixture({ tier: "free", minutes: 30 }));
    useAutoClipDraft.getState().setSource({ kind: "asset", assetId: "ast_1", title: "Long talk", durationSec: 59 * 60 });
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: "Generate clips" }));
    expect(await screen.findByText("This video needs 59 Clip Minutes and you have 30.")).toBeOnTheScreen();
    expect(server.to("POST", "/jobs")).toHaveLength(0);
    // 29 minutes short, 3 minutes per credit.
    await act(async () => press("Use 10 AI credits for the rest"));
    await waitFor(() => expect(r.getPathname()).toBe("/create/run/run_p1"));
    expect(server.to("POST", "/jobs")[0]!.body).toMatchObject({ allowCreditOverflow: true });
  });

  it("shows the server's refusal for a link it measured, and can go get minutes", async () => {
    jobAnswer = () => [402, { error: "This video needs 45 Clip Minutes and you have 30.", code: "insufficient_minutes", required: 45, balance: 30, overflowCredits: 5 }];
    useAutoClipDraft.getState().setSource({ kind: "link", url: "https://vimeo.com/1", title: null, durationSec: null });
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: "Generate clips" }));
    expect(await screen.findByText("This video needs 45 Clip Minutes and you have 30.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Use 5 AI credits for the rest" })).toBeOnTheScreen();
    await press("See your balance");
    await waitFor(() => expect(r.getPathname()).toBe("/you/credits"));
  });

  it("checks a picked file against the plan's size limit", async () => {
    server.restore();
    serve(accountFixture({ tier: "free", minutes: 15 })); // Free: 1 GB
    pickDocument.mockResolvedValue(picked("talk.mp4", 1100 * MB, "video/mp4"));
    await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Upload video/ }));
    await fireEvent.press(screen.getByRole("radio", { name: /^Files/ }));
    expect(await screen.findByText(/over your Starter plan's 1 GB limit/)).toBeOnTheScreen();
    expect(useAutoClipDraft.getState().source).toBeNull();
  });

  it("checks a gallery video's length against the plan", async () => {
    server.restore();
    serve(accountFixture({ tier: "free", minutes: 30 })); // Free: 30 min
    pickImage.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///cache/long.mp4", fileName: "long.mp4", fileSize: 50 * MB, mimeType: "video/mp4", duration: 45 * 60 * 1000, width: 1080, height: 1920 }] });
    await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Upload video/ }));
    await fireEvent.press(screen.getByRole("radio", { name: /^Gallery/ }));
    expect(await screen.findByText(/over your Starter plan's 30 min limit/)).toBeOnTheScreen();
  });

  it("uploads a picked file, then starts the run from it", async () => {
    setUploadIO({
      readPart: async () => "file:///cache/part",
      putPart: async (_p, _u, onBytes) => (onBytes(1), { status: 200, etag: '"e1"' }),
      fileExists: () => true,
      load: async () => null,
      save: async () => {},
    });
    pickDocument.mockResolvedValue(picked("talk.mov", 3 * MB, "video/quicktime"));
    const r = await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Upload video/ }));
    await fireEvent.press(screen.getByRole("radio", { name: /^Files/ }));
    expect(await screen.findByText("talk.mov")).toBeOnTheScreen();
    expect(screen.getByText("1 min / video min")).toBeOnTheScreen();
    await act(async () => press("Generate clips"));
    await waitFor(() => expect(r.getPathname()).toBe("/create/run/run_p1"));
    expect(server.to("POST", "/uploads")[0]!.body).toEqual({ name: "talk.mov", mimeType: "video/quicktime", sizeBytes: 3 * MB });
    expect(server.to("POST", "/jobs")[0]!.body).toMatchObject({ source: { kind: "asset", assetId: "ast_up" } });
  });

  it("keeps the clip count between 1 and 20", async () => {
    await open("/create/autoclip");
    const stepper = await screen.findByRole("adjustable", { name: "Clips" });
    for (let i = 0; i < 15; i++) await fireEvent(stepper, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    expect(useAutoClipDraft.getState().settings.clipCount).toBe(20);
    for (let i = 0; i < 25; i++) await fireEvent(stepper, "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
    expect(useAutoClipDraft.getState().settings.clipCount).toBe(1);
  });

  it("turns captions off", async () => {
    await open("/create/autoclip");
    await fireEvent.press(await screen.findByRole("button", { name: /^Captions, Clean/ }));
    await fireEvent.press(screen.getByLabelText("Add captions"));
    await waitFor(() => expect(useAutoClipDraft.getState().settings.captionTemplateId).toBeNull());
    expect(screen.getByText("Captions off")).toBeOnTheScreen();
  });

  it("says when AutoClip can't load", async () => {
    server.restore();
    server = installFakeApi({});
    await open("/create/autoclip");
    expect(await screen.findByText("Couldn’t load AutoClip")).toBeOnTheScreen();
  });
});

describe("AI Media", () => {
  beforeEach(() => {
    jest.useRealTimers();
    resetAssetMocks();
  });

  it("opens on the tab it was asked for", async () => {
    await open("/create/ai-media?tab=voiceover");
    expect(await screen.findByLabelText("Script")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Voiceover" })).toBeSelected();
  });

  it("locks models above the plan", async () => {
    setMockScenario("account", "empty"); // a Free account
    await open("/create/ai-media");
    await screen.findByLabelText("10 AI credits left");
    await fireEvent.press(await screen.findByTestId("model-seedream-5.0"));
    expect(await screen.findByText("Seedream 5.0 needs the Creator plan.")).toBeOnTheScreen();
    expect(screen.getByText("2 credits")).toBeOnTheScreen(); // still on the free default
  });

  it("adds a preset's style words to the prompt", async () => {
    await open("/create/ai-media");
    await fireEvent.changeText(await screen.findByLabelText("Prompt"), "A red bicycle.");
    await press("Presets");
    await fireEvent.press(screen.getByRole("radio", { name: /^Cinematic/ }));
    expect(screen.getByLabelText("Prompt").props.value).toBe("A red bicycle, cinematic lighting, anamorphic, film grain");
  });

  it("the prompt generator rewrites the prompt", async () => {
    await open("/create/ai-media");
    await fireEvent.changeText(await screen.findByLabelText("Prompt"), "A lighthouse");
    await press("Prompt generator");
    await waitFor(() => expect(screen.getByLabelText("Prompt").props.value).toBe("A lighthouse, golden hour light, shallow depth of field, rich colour"));
  });

  it("cancels a running job and says the credits came back (JOB-T1)", async () => {
    holdToolJobs(true);
    await open("/create/ai-media");
    await fireEvent.changeText(await screen.findByLabelText("Prompt"), "A lighthouse in a storm");
    await press("Generate image");
    expect(await screen.findByText(/^Generating with/)).toBeOnTheScreen();
    await fireEvent.press(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("Cancelled. Your credits were refunded.")).toBeOnTheScreen();
    expect(screen.queryByText(/^Generating with/)).toBeNull();
    expect(screen.queryByText("Image ready. Saved to Assets.")).toBeNull();
  });

  it("generates an image into the results and Assets, and stars it", async () => {
    await open("/create/ai-media");
    await screen.findAllByLabelText(/^Generated image/);
    const before = screen.getAllByLabelText(/^Generated image/).length;
    await fireEvent.changeText(screen.getByLabelText("Prompt"), "A lighthouse in a storm");
    await press("Generate image");
    expect(await screen.findByText(/^Generating with/)).toBeOnTheScreen();
    expect(await screen.findByText("Image ready. Saved to Assets.")).toBeOnTheScreen();
    await waitFor(() => expect(screen.getAllByLabelText(/^Generated image/).length).toBe(Math.min(6, before + 1)));
    expect(screen.getByLabelText("Generated image: A lighthouse in a storm")).toBeOnTheScreen();
    jest.useRealTimers(); // renderRouter turned fake timers on; the mock store waits on real ones
    const saved = (await getAssets()).find((a) => a.name === "A lighthouse in a storm")!;
    expect(saved).toMatchObject({ kind: "image", source: "image-generator", madeWith: "Gemini 2.5 Flash Image" });
    await fireEvent.press(screen.getAllByRole("button", { name: "Add to favourites" })[0]!);
    await screen.findByRole("button", { name: "Remove from favourites" });
    // The star shows at once; the PATCH lands a moment later.
    let favorite = false;
    for (let i = 0; i < 50 && !favorite; i++) favorite = !!(await getAssets()).find((a) => a.id === saved.id)?.favorite;
    expect(favorite).toBe(true);
  });

  it("explains a failed generation, refunded", async () => {
    setMockScenario("tools", "error");
    await open("/create/ai-media");
    await fireEvent.changeText(await screen.findByLabelText("Prompt"), "A lighthouse in a storm");
    await press("Generate image");
    expect(await screen.findByText("The model didn’t return an image. Your credits were refunded.")).toBeOnTheScreen();
  });

  it("says when there aren't enough credits", async () => {
    const restore = installMockServer({ ...MOCK_ROUTES, "POST /jobs": async () => { throw new ApiError("Insufficient credits", 402); } });
    try {
      await open("/create/ai-media");
      await fireEvent.changeText(await screen.findByLabelText("Prompt"), "A lighthouse in a storm");
      await screen.findByLabelText("1,171 AI credits left");
      await press("Generate image");
      // Says what's short, sells nothing (docs/mobile/BILLING.md B2).
      expect(await screen.findByText("This needs 2 AI credits and you have 1171. Your plan’s credits refill each month.")).toBeOnTheScreen();
      expect(screen.getByRole("button", { name: "See your credits" })).toBeOnTheScreen();
    } finally {
      restore();
    }
  });

  it("prices a voiceover by length", async () => {
    await open("/create/ai-media?tab=voiceover");
    expect(await screen.findByText("1 credit")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Script"), "x".repeat(251));
    expect(screen.getByText("2 credits")).toBeOnTheScreen();
  });

  it("plays a voice's sample, then reads the script in it into Assets", async () => {
    const player = (jest.requireMock("expo-audio") as { __player: { replace: jest.Mock } }).__player;
    await open("/create/ai-media?tab=voiceover");
    await fireEvent.press(await screen.findByRole("button", { name: /^Voice: Brian/ }));
    await fireEvent.press(screen.getByRole("radio", { name: /^Aria/ }));
    await press("Play a sample of Aria");
    expect(player.replace).toHaveBeenCalledWith({ uri: "https://cdn.test/voices/aria.mp3" });
    await fireEvent.changeText(screen.getByLabelText("Script"), "Nobody tells you this part.");
    await press("Generate voiceover");
    expect(await screen.findByText("Voiceover ready. Saved to Assets.")).toBeOnTheScreen();
    expect(await screen.findByText("Voiceover · Aria")).toBeOnTheScreen();
    expect(screen.getByLabelText("Script").props.value).toBe("");
  });

  it("rejects audio files over 50 MB", async () => {
    pickDocument.mockResolvedValue(picked("song.wav", 60 * MB, "audio/wav"));
    await open("/create/ai-media?tab=vocal");
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose an audio or video file/ }));
    await press("From this phone");
    expect(await screen.findByText("That file is over the 50 MB limit.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Remove vocals" })).toBeDisabled();
  });

  it("uploads a file from the phone into Assets, prices it by length, then cleans it", async () => {
    setToolUploadIO({ readPart: async () => "file:///cache/part", putPart: async (_p, _u, onBytes) => (onBytes(1), { status: 200, etag: '"e1"' }), fileExists: () => true, load: async () => null, save: async () => {} });
    pickDocument.mockResolvedValue(picked("take.m4a", 2 * MB, "audio/mp4"));
    await open("/create/ai-media?tab=enhance");
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose an audio or video file/ }));
    await press("From this phone");
    // 12 s, as the phone measured it: 8 credits a minute, rounded up.
    expect(await screen.findByText("0:12 · 2 MB")).toBeOnTheScreen();
    expect(screen.getByText("2 credits")).toBeOnTheScreen();
    await press("Enhance speech");
    expect(await screen.findByText("Clean audio ready. Saved to Assets.")).toBeOnTheScreen();
    jest.useRealTimers();
    const all = await getAssets();
    expect(all.find((a) => a.name === "take.m4a")).toMatchObject({ kind: "audio", durationSec: 12 });
    expect(all.find((a) => a.source === "enhance-speech")).toBeTruthy();
  });

  it("runs on a file already in Assets, and won't take one that's too long", async () => {
    await open("/create/ai-media?tab=vocal");
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose an audio or video file/ }));
    expect(await screen.findByRole("radio", { name: "Ep. 41 — vocals removed, Longer than 5 min" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Founders Pod Ep. 42 — audio, Over 50 MB" })).toBeDisabled();
    await fireEvent.press(screen.getByRole("radio", { name: /^Intro sting — neon/ }));
    expect(await screen.findByText("0:06 · 655 KB · in Assets")).toBeOnTheScreen();
    expect(screen.getByText("1 credit")).toBeOnTheScreen();
    await press("Remove vocals");
    expect(await screen.findByText("Instrumental ready. Saved to Assets.")).toBeOnTheScreen();
  });
});

describe("File tools", () => {
  beforeEach(() => {
    jest.useRealTimers();
    resetAssetMocks();
  });
  const chooseFromAssets = async (name: RegExp, label = /^C/) => {
    await fireEvent.press(await screen.findByRole("button", { name: label }));
    await fireEvent.press(await screen.findByRole("radio", { name }));
  };

  it("background remover: a photo from the phone, uploaded to Assets, cut out for 1 credit", async () => {
    setToolUploadIO({ readPart: async () => "file:///cache/part", putPart: async (_p, _u, onBytes) => (onBytes(1), { status: 200, etag: '"e1"' }), fileExists: () => true, load: async () => null, save: async () => {} });
    pickDocument.mockResolvedValue(picked("me.png", MB, "image/png"));
    await open("/create/tool/background-remover");
    await fireEvent.press(await screen.findByRole("button", { name: /^Choose an image, up to 10 MB/ }));
    await press("From this phone");
    expect(await screen.findByText("1 MB")).toBeOnTheScreen();
    expect(screen.getByText("1 credit")).toBeOnTheScreen();
    await press("Background remover");
    expect(await screen.findByText("Background removed. Saved to Assets.")).toBeOnTheScreen();
    expect(await screen.findByLabelText(/^Generated image: photo-no-bg-/)).toBeOnTheScreen();
    expect(lastToolJob()).toMatchObject({ type: "background-remover", assetId: expect.stringMatching(/^up/) });
  });

  it("face swap: Pro and up; puts the face onto the other photo", async () => {
    setMockScenario("account", "empty"); // a Free account
    const { unmount } = await open("/create/tool/face-swap");
    expect(await screen.findByText("Face swap is on Pro and up")).toBeOnTheScreen();
    await unmount();
    resetMockScenarios();
    await open("/create/tool/face-swap");
    await screen.findByLabelText("1,171 AI credits left");
    await chooseFromAssets(/^Guest portrait.png/, /^Face: choose an image/);
    await chooseFromAssets(/^Summit.jpg/, /^Photo to put it on: choose an image/);
    expect(screen.getByText("2 credits")).toBeOnTheScreen();
    // Both photos chosen, but no consent yet: the button stays off.
    expect(screen.getByRole("button", { name: "Face swap" })).toBeDisabled();
    await fireEvent(screen.getByRole("switch", { name: "I have permission to use both faces" }), "valueChange", true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Face swap" })).toBeEnabled());
    await press("Face swap");
    expect(await screen.findByText("Face swapped. Saved to Assets.")).toBeOnTheScreen();
    expect(lastToolJob()).toMatchObject({ type: "face-swap", faceAssetId: "a6", targetAssetId: "a4", consent: true });
  });

  it("voice changer: priced by length, in the chosen voice, with its settings", async () => {
    await open("/create/tool/voice-changer");
    await chooseFromAssets(/^Intro sting — neon/);
    expect(await screen.findByText("0:06 · 655 KB · in Assets")).toBeOnTheScreen();
    expect(screen.getByText("1 credit")).toBeOnTheScreen();
    await fireEvent.press(await screen.findByRole("button", { name: /^Voice: Brian/ }));
    await fireEvent.press(screen.getByRole("radio", { name: /^Aria/ }));
    await fireEvent(screen.getByRole("switch", { name: "Remove background noise" }), "valueChange", true);
    await press("Voice changer");
    expect(await screen.findByText("New voice ready. Saved to Assets.")).toBeOnTheScreen();
    expect(lastToolJob()).toMatchObject({ type: "voice-changer", assetId: "a5", voiceId: "aria", removeNoise: true, speed: 1 });
  });

  it("subtitle remover: a video from Assets, priced by its length", async () => {
    await open("/create/tool/subtitle-remover");
    await chooseFromAssets(/^Intro clip.mp4/);
    expect(await screen.findByText("5 credits")).toBeOnTheScreen(); // 41 s: 1 credit per started 10 s
    await press("Subtitle remover");
    expect(await screen.findByText("Captions removed. Saved to Assets.")).toBeOnTheScreen();
    expect(await screen.findByText(/^subtitle-removed-/)).toBeOnTheScreen();
  });

  it("says when a tool isn't in the app", async () => {
    await open("/create/tool/youtube-downloader");
    expect(await screen.findByText("This tool isn’t in the app")).toBeOnTheScreen();
  });
});
