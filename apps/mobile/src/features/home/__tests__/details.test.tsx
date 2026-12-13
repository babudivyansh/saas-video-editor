import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay } from "@mocks/core";
import { BackHandler } from "react-native";
import { makeWrapper } from "@/test/providers";
import HomeLayout from "@/app/(tabs)/home/_layout";
import { ActiveDetail, ClipsDetail, CreditsDetail, EarnDetail, LevelDetail, MinutesDetail } from "../HomeDetails";
import { HomeScreen } from "../HomeScreen";

const routes = {
  "home/_layout": HomeLayout,
  "home/index": HomeScreen,
  "home/minutes": MinutesDetail,
  "home/credits": CreditsDetail,
  "home/clips": ClipsDetail,
  "home/active": ActiveDetail,
  "home/level": LevelDetail,
  "home/earn": EarnDetail,
  "home/recommended-tools": () => null,
  "create/autoclip": () => null,
  social: () => null,
  "you/credits": () => null,
  "projects/[projectId]": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
});

describe("Home's sections open in detail (MOTION-004)", () => {
  it.each([
    [/^Clip minutes, /, "/home/minutes"],
    [/^AI credits, /, "/home/credits"],
    [/^Total clips, /, "/home/clips"],
    [/^Active projects, /, "/home/active"],
    [/^Creator level, /, "/home/level"],
    [/^Earn credits\. /, "/home/earn"],
  ])("%s", async (label, path) => {
    await open("/home");
    await fireEvent.press(await screen.findByRole("button", { name: label }));
    await waitFor(() => expect(screen).toHavePathname(path));
  });

  it("goes back to Home from the button", async () => {
    await open("/home");
    await fireEvent.press(await screen.findByRole("button", { name: /^Creator level, / }));
    await waitFor(() => expect(screen).toHavePathname("/home/level"));
    const backs = screen.getAllByRole("button", { name: "Back" });
    await fireEvent.press(backs[backs.length - 1]!);
    await waitFor(() => expect(screen).toHavePathname("/home"));
  });

  it("goes to Home when a link opened the page", async () => {
    await open("/home/credits");
    await fireEvent.press(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen).toHavePathname("/home"));
  });

  it("shows the week and where credits went", async () => {
    await open("/home/credits");
    expect(await screen.findByText("Where they went in 30 days")).toBeOnTheScreen();
    expect(screen.getByText("AI image")).toBeOnTheScreen();
    expect(screen.getByText("30 credits used")).toBeOnTheScreen();
  });

  it("links each XP task to where it's done, and leaves the web-only one alone", async () => {
    await open("/home/level");
    expect(await screen.findByText("360 XP to Elite Creator")).toBeOnTheScreen();
    expect(screen.getByText("On clipiro.com")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Track a social account"));
    await waitFor(() => expect(screen).toHavePathname("/social"));
  });

  it("makes a referral link on request", async () => {
    await open("/home/earn");
    await fireEvent.press(await screen.findByRole("button", { name: "Get my link" }));
    expect(await screen.findByText("https://clipiro.com/r/maya")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Copy" })).toBeOnTheScreen();
  });

  it("Android's Back closes it too", async () => {
    const listen = jest.spyOn(BackHandler, "addEventListener");
    await open("/home");
    await fireEvent.press(await screen.findByRole("button", { name: /^Clip minutes, / }));
    await waitFor(() => expect(screen).toHavePathname("/home/minutes"));
    const pressBack = listen.mock.calls[listen.mock.calls.length - 1]![1];
    await act(async () => void (pressBack as () => void)());
    await waitFor(() => expect(screen).toHavePathname("/home"));
  });
});
