import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetAnalyticsMocks } from "@mocks/analytics";
import { resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import * as Sharing from "expo-sharing";
import { Share } from "react-native";
import { makeWrapper } from "@/test/providers";
import { AnalyticsOverviewScreen, AudienceScreen, CompetitorsScreen } from "../analytics";
import { ReportsScreen } from "../ReportsScreen";

const routes = {
  "social/insights/account-analytics/index": AnalyticsOverviewScreen,
  "social/insights/account-analytics/audience": AudienceScreen,
  "social/insights/account-analytics/competitors": CompetitorsScreen,
  "social/insights/account-analytics/reports": ReportsScreen,
  "social/insights/content-performance": () => null,
  "social/insights/platform-analytics": () => null,
  "social/index": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  resetAnalyticsMocks();
});

describe("Analytics overview", () => {
  it("shows accounts with their health and generates the weekly summary", async () => {
    await open("/social/insights/account-analytics");
    expect(await screen.findByRole("button", { name: "Instagram, 5.6k followers, needs reconnecting" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "YouTube, 12.4k followers, healthy" })).toBeOnTheScreen();
    // The summary is per account: the healthiest one (YouTube) first.
    await fireEvent.press(await screen.findByRole("button", { name: "Generate · 2 cr" }));
    expect(await screen.findByText(/Views rose 18%/)).toBeOnTheScreen();
    expect(screen.getByText("• Post on Monday evenings: Your audience is most active then")).toBeOnTheScreen();
  });

  it("says no credits were charged when the summary fails", async () => {
    await open("/social/insights/account-analytics");
    await screen.findByRole("button", { name: "Generate · 2 cr" });
    setMockScenario("summary", "error");
    await press("Generate · 2 cr");
    expect(await screen.findByText(/No credits were charged/)).toBeOnTheScreen();
  });

  it("asks to connect an account when none is linked", async () => {
    setMockScenario("social", "empty");
    await open("/social/insights/account-analytics");
    expect(await screen.findByText("Connect an account first")).toBeOnTheScreen();
  });
});

describe("Audience", () => {
  it("shows the gender split, age and the best time online", async () => {
    await open("/social/insights/account-analytics/audience");
    expect(await screen.findByLabelText("Women 58%, men 40%, other 2%")).toBeOnTheScreen();
    expect(screen.getByText(/^Best: Mon 8 PM/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: "YouTube" }));
    expect(await screen.findByLabelText("Women 47%, men 52%, other 1%")).toBeOnTheScreen();
  });
});

describe("Competitors", () => {
  it("compares you with tracked accounts", async () => {
    await open("/social/insights/account-analytics/competitors");
    expect(await screen.findByLabelText("You @maya.okafor: 5.6k followers, 6.8% engagement, 4.2 posts a week")).toBeOnTheScreen();
    expect(screen.getByText("Tracked · 2 of 3")).toBeOnTheScreen();
    expect(screen.getByText(/Build Pod leads on engagement at 7\.4%/)).toBeOnTheScreen();
  });

  it("rejects a duplicate, adds a new handle, then hides Add at the cap", async () => {
    await open("/social/insights/account-analytics/competitors");
    await fireEvent.press(await screen.findByRole("button", { name: "Add competitor" }));
    await fireEvent.changeText(screen.getByLabelText("Public handle"), "@riatalks");
    await press("Start tracking");
    expect(await screen.findByText("You already track that account.")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Public handle"), "creatorlab");
    await press("Start tracking");
    expect(await screen.findByText("Tracked · 3 of 3")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Add competitor" })).toBeNull();
  });

  it("stops tracking after confirming", async () => {
    await open("/social/insights/account-analytics/competitors");
    await fireEvent.press(await screen.findByRole("button", { name: "Stop tracking Build Pod" }));
    await press("Stop tracking");
    expect(await screen.findByText("Tracked · 1 of 3")).toBeOnTheScreen();
  });
});

describe("Reports", () => {
  it("validates and creates a scheduled report", async () => {
    await open("/social/insights/account-analytics/reports");
    await fireEvent.press(await screen.findByRole("button", { name: "New report" }));
    await press("Generate report");
    expect(await screen.findByText("Name the report")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Name"), "Sponsor recap");
    await fireEvent.press(screen.getByRole("tab", { name: "Monthly" }));
    await press("Save and schedule");
    expect(await screen.findByText(/emailed monthly/)).toBeOnTheScreen();
    expect(screen.getAllByText("Sponsor recap").length).toBeGreaterThan(0);
  });

  it("downloads a finished report to the share sheet", async () => {
    await open("/social/insights/account-analytics/reports");
    await fireEvent.press(await screen.findByRole("button", { name: "Download Monthly performance · Sep" }));
    await waitFor(() =>
      expect(Sharing.shareAsync).toHaveBeenCalledWith("file:///cache/clipiro-report-2026-09-30.pdf", { mimeType: "application/pdf", dialogTitle: "clipiro-report-2026-09-30.pdf" }),
    );
  });

  it("creates a share link and revokes it", async () => {
    await open("/social/insights/account-analytics/reports");
    await screen.findByText("Sponsor view · all accounts");
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction", activityType: undefined });
    await fireEvent.press(screen.getByRole("link", { name: "New link" }));
    // Every account is picked to start with; this link shows YouTube only.
    await fireEvent.press(screen.getAllByRole("button", { name: "Instagram" }).at(-1)!);
    await fireEvent.press(screen.getAllByRole("button", { name: "Facebook" }).at(-1)!);
    await press("Create link");
    const name = "YouTube · KPIs, Trends, Content";
    expect(await screen.findByText(name)).toBeOnTheScreen();
    // The URL is shown once, straight into the share sheet.
    await waitFor(() => expect(share).toHaveBeenCalledWith({ message: expect.stringMatching(/^https:\/\/clipiro\.com\/report\/social\//) }));
    await press(`Revoke ${name}`);
    await press("Revoke link");
    await waitFor(() => expect(screen.queryByText(name)).toBeNull());
  });
});
