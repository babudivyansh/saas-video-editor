import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { installMockServer, MOCK_ROUTES, reportsSent } from "@/test/mockServer";
import { makeWrapper } from "@/test/providers";
import { AiAssetsScreen } from "../../assets/AiAssetsScreen";
import { AIMediaScreen } from "../../create/AIMediaScreen";
import { AssistantScreen } from "../../home/AssistantScreen";
import { ProjectScreen } from "../../projects/ProjectScreen";

// SEC-T3: every AI result can be reported in at most two taps, and the
// report reaches the server (Play's AI-generated content policy).

const routes = {
  "projects/assets/ai-assets": AiAssetsScreen,
  "projects/assets/index": () => null,
  "create/ai-media": AIMediaScreen,
  "projects/[projectId]": ProjectScreen,
  "projects/index": () => null,
  assistant: AssistantScreen,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

/** Picks a reason, adds a note and sends. */
async function fillAndSend(reason: string, note?: string) {
  expect(await screen.findByText("Report this result")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Send report" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("radio", { name: new RegExp(`^${reason}`) }));
  if (note) await fireEvent.changeText(screen.getByLabelText("Note (optional)"), note);
  await act(async () => press("Send report"));
}

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  reportsSent.length = 0;
});

describe("Report this result", () => {
  it("reports an AI image from AI Assets in two taps", async () => {
    await open("/projects/assets/ai-assets");
    await fireEvent.press(await screen.findByRole("button", { name: /made with Seedream 5\.0$/ }));
    await press("Report this result");
    await fillAndSend("Real person without consent", "  That's my neighbour  ");
    expect(await screen.findByText("Report sent. Thanks, we’ll take a look.")).toBeOnTheScreen();
    expect(reportsSent).toEqual([{ targetKind: "asset", targetId: "ai1", reason: "real_person", note: "That's my neighbour" }]);
    expect(screen.queryByText("Report this result")).toBeNull();
  });

  it("reports a voiceover through its row's menu", async () => {
    await open("/projects/assets/ai-assets");
    await fireEvent.press((await screen.findAllByRole("button", { name: /^More for / }))[0]!);
    await press("Report this result");
    await fillAndSend("Hateful or violent");
    await waitFor(() => expect(reportsSent[0]).toMatchObject({ targetKind: "asset", reason: "hateful" }));
  });

  it("reports a tool result in one tap", async () => {
    await open("/create/ai-media");
    await fireEvent.press((await screen.findAllByRole("button", { name: /^Report / }))[0]!);
    await fillAndSend("Copyright");
    await waitFor(() => expect(reportsSent[0]).toMatchObject({ targetKind: "asset", reason: "copyright" }));
  });

  it("reports a clip from the clip sheet", async () => {
    await open("/projects/founders-pod-ep-42");
    await fireEvent.press(await screen.findByRole("button", { name: /^The exact cold-email script/ }));
    await press("Report");
    await fillAndSend("Something else");
    await waitFor(() => expect(reportsSent[0]).toMatchObject({ targetKind: "clip", reason: "other" }));
    expect(reportsSent[0]!.note).toBeUndefined();
  });

  it("reports an Assistant reply with a long-press, or TalkBack's action", async () => {
    await open("/assistant");
    // Events bubble from the reply's text up to the Pressable that handles them.
    const node = await screen.findByText(/have the strongest hooks for Shorts/);
    await fireEvent(node, "longPress");
    await fillAndSend("Sexual or nudity");
    await waitFor(() => expect(reportsSent[0]).toEqual({ targetKind: "reply", targetId: "m2", reason: "sexual" }));
    await fireEvent(node, "accessibilityAction", { nativeEvent: { actionName: "report" } });
    expect(await screen.findByText("Report this result")).toBeOnTheScreen();
  });

  it("says when someone has sent too many reports today", async () => {
    const restore = installMockServer({ ...MOCK_ROUTES, "POST /reports": async () => [429, { error: "Too many requests" }] });
    await open("/projects/assets/ai-assets");
    await fireEvent.press(await screen.findByRole("button", { name: /made with Seedream 5\.0$/ }));
    await press("Report this result");
    await fillAndSend("Copyright");
    expect(await screen.findByText("You’ve sent a lot of reports today. Try again tomorrow.")).toBeOnTheScreen();
    expect(screen.getByText("Report this result")).toBeOnTheScreen();
    restore();
  });
});
