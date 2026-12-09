import { act, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { makeWrapper } from "@/test/providers";
import { AutoClipScreen } from "../../create/AutoClipScreen";
import { useAutoClipDraft } from "../../create/draft";
import { ShareIntentHandler, fromShareIntent, useSharedInput } from "../shareIntent";

// AUTO-T3: Share-to-Clipiro opens AutoClip with the source filled in, once
// someone is signed in; AutoClip checks it like a pick made there.

declare const global: { __shareIntent?: unknown };
const MB = 1024 * 1024;
const video = { path: "file:///cache/share/talk.mp4", mimeType: "video/mp4", fileName: "talk.mp4", size: 40 * MB, width: 1080, height: 1920, duration: 95_000 };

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
  global.__shareIntent = null;
});

describe("what a share means", () => {
  it("reads a video, a link inside text, and refuses the rest", () => {
    expect(fromShareIntent({ files: [video], text: null, webUrl: null, type: "media" } as never)).toEqual({
      kind: "file", uri: video.path, name: "talk.mp4", sizeBytes: 40 * MB, mimeType: "video/mp4", durationSec: 95, width: 1080, height: 1920,
    });
    expect(fromShareIntent({ files: null, text: "Watch this (https://vimeo.com/123).", webUrl: null, type: "text" } as never)).toEqual({ kind: "link", url: "https://vimeo.com/123", title: null });
    expect(fromShareIntent({ files: [{ ...video, mimeType: "image/jpeg" }], text: null, webUrl: null, type: "media" } as never)).toMatchObject({ kind: "unsupported" });
    expect(fromShareIntent({ files: null, text: "hello", webUrl: null, type: "text" } as never)).toMatchObject({ kind: "unsupported" });
  });
});

describe("Share to Clipiro", () => {
  it("opens AutoClip with a shared video as the upload", async () => {
    global.__shareIntent = { files: [video], text: null, webUrl: null, type: "media" };
    const r = await open();
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    await waitFor(() => expect(useAutoClipDraft.getState().source).toMatchObject({ kind: "upload", fileName: "talk.mp4", durationSec: 95, uri: video.path }));
    expect(useSharedInput.getState().pending).toBeNull();
  });

  it("fills in a shared link, and refuses YouTube with the app's message (D3)", async () => {
    global.__shareIntent = { files: null, text: "https://vimeo.com/76979871", webUrl: "https://vimeo.com/76979871", type: "weburl" };
    const r = await open();
    await waitFor(() => expect(r.getPathname()).toBe("/create/autoclip"));
    await waitFor(() => expect(useAutoClipDraft.getState().source).toMatchObject({ kind: "link", url: "https://vimeo.com/76979871" }));

    await act(() => useSharedInput.getState().set({ kind: "link", url: "https://youtu.be/abc", title: null }));
    expect(await screen.findByText("YouTube links aren't supported in the app yet. Upload the file instead.")).toBeOnTheScreen();
    expect(useAutoClipDraft.getState().source).toMatchObject({ url: "https://vimeo.com/76979871" });
  });

  it("waits for sign-in before opening AutoClip", async () => {
    global.__shareIntent = { files: [video], text: null, webUrl: null, type: "media" };
    const r = await open(false);
    await waitFor(() => expect(useSharedInput.getState().pending).toMatchObject({ kind: "file" }));
    expect(r.getPathname()).toBe("/");
  });
});
