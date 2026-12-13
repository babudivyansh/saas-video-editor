import { act, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { makeWrapper } from "@/test/providers";
import { AutoClipScreen } from "../../create/AutoClipScreen";
import { useAutoClipDraft } from "../../create/draft";
import { ShareIntentHandler, fromShared, useSharedInput } from "../shareIntent";

// AUTO-T3: Share-to-Clipiro opens AutoClip with the source filled in, once
// someone is signed in; AutoClip checks it like a pick made there.

declare const global: { __shared?: unknown; __onShared?: () => void };
const MB = 1024 * 1024;
const video = { type: "file" as const, uri: "file:///cache/share/talk.mp4", mimeType: "video/mp4", name: "talk.mp4", sizeBytes: 40 * MB, width: 1080, height: 1920, durationMs: 95_000 };
const text = (t: string) => ({ type: "text" as const, text: t, title: null });

function Home({ signedIn }: { signedIn: boolean }) {
  return <ShareIntentHandler signedIn={signedIn} />;
}
const open = async (signedIn = true) =>
  renderRouter({ index: () => <Home signedIn={signedIn} />, "create/autoclip": AutoClipScreen, "create/run/[jobId]": () => null }, { initialUrl: "/", wrapper: makeWrapper() });

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  useAutoClipDraft.getState().reset();
  useSharedInput.getState().set(null);
  global.__shared = null;
});

describe("what a share means", () => {
  it("reads a video, a link inside text, and refuses the rest", () => {
    expect(fromShared(video)).toEqual({
      kind: "file", uri: video.uri, name: "talk.mp4", sizeBytes: 40 * MB, mimeType: "video/mp4", durationSec: 95, width: 1080, height: 1920,
    });
    expect(fromShared(text("Watch this (https://vimeo.com/123)."))).toEqual({ kind: "link", url: "https://vimeo.com/123", title: null });
    expect(fromShared({ ...video, mimeType: "image/jpeg" })).toMatchObject({ kind: "unsupported" });
    expect(fromShared(text("hello"))).toMatchObject({ kind: "unsupported" });
    expect(fromShared({ type: "error", reason: "space" })).toMatchObject({ kind: "unsupported", message: expect.stringMatching(/low on space/) });
    expect(fromShared({ type: "error", reason: "unreadable" })).toMatchObject({ kind: "unsupported", message: expect.stringMatching(/couldn’t open that file/) });
  });
});

describe("Share to Clipiro", () => {
  it("opens AutoClip with a shared video as the upload", async () => {
    global.__shared = video;
    const r = await open();
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    await waitFor(() => expect(useAutoClipDraft.getState().source).toMatchObject({ kind: "upload", fileName: "talk.mp4", durationSec: 95, uri: video.uri }));
    expect(useSharedInput.getState().pending).toBeNull();
  });

  it("fills in a shared link, and refuses YouTube with the app's message (D3)", async () => {
    global.__shared = text("https://vimeo.com/76979871");
    const r = await open();
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    await waitFor(() => expect(useAutoClipDraft.getState().source).toMatchObject({ kind: "link", url: "https://vimeo.com/76979871" }));

    await act(() => useSharedInput.getState().set({ kind: "link", url: "https://youtu.be/abc", title: null }));
    expect(await screen.findByText("YouTube links aren't supported in the app yet. Upload the file instead.")).toBeOnTheScreen();
    expect(useAutoClipDraft.getState().source).toMatchObject({ url: "https://vimeo.com/76979871" });
  });

  it("takes a share that arrives while the app is open", async () => {
    const r = await open();
    expect(r.getPathname()).toBe("/");
    global.__shared = video;
    await act(async () => global.__onShared!());
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
  });

  it("waits for sign-in before opening AutoClip", async () => {
    global.__shared = video;
    const r = await open(false);
    await waitFor(() => expect(useSharedInput.getState().pending).toMatchObject({ kind: "file" }));
    expect(r.getPathname()).toBe("/");
  });
});
