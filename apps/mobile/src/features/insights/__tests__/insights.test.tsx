import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import * as Sharing from "expo-sharing";
import { makeWrapper } from "@/test/providers";
import { describeTrend } from "../charts";
import { useRange } from "../queries";
import { ContentScreen, InsightsOverviewScreen, PlatformsScreen } from "../screens";

const routes = {
  "social/insights/index": InsightsOverviewScreen,
  "social/insights/content-performance": ContentScreen,
  "social/insights/platform-analytics": PlatformsScreen,
  "social/insights/account-analytics/index": () => null,
  "social/index": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  useRange.setState({ range: 30 });
});

describe("Insights", () => {
  it("shows the period's totals and changes the period", async () => {
    await open("/social/insights");
    expect(await screen.findByLabelText("Total views: 412k, up 18%")).toBeOnTheScreen();
    await press("Period: last 30 days. Change");
    await fireEvent.press(screen.getByRole("radio", { name: "Last 7 days" }));
    expect(await screen.findByLabelText("Total views: 96.1k, up 18%")).toBeOnTheScreen();
    expect(useRange.getState().range).toBe(7);
  });

  it("asks to connect an account when none is linked", async () => {
    setMockScenario("social", "empty");
    const r = await open("/social/insights");
    expect(await screen.findByText("Connect an account to see insights")).toBeOnTheScreen();
    await press("Connect an account");
    await waitFor(() => expect(r.getPathname()).toBe("/social"));
  });

  it("offers a retry when insights fail", async () => {
    setMockScenario("insights", "error");
    await open("/social/insights");
    expect(await screen.findByText("Couldn’t load insights")).toBeOnTheScreen();
  });

  it("switches tabs in place", async () => {
    const r = await open("/social/insights");
    await screen.findByLabelText(/^Total views/);
    await fireEvent.press(screen.getByRole("tab", { name: "Content" }));
    await waitFor(() => expect(r.getPathname()).toBe("/social/insights/content-performance"));
  });
});

describe("Content", () => {
  it("ranks posts by the chosen metric", async () => {
    await open("/social/insights/content-performance");
    await screen.findByLabelText("Best time: 6 PM");
    const first = () => screen.getAllByLabelText(/^\d\. /)[0];
    expect(first()).toHaveProp("accessibilityLabel", expect.stringMatching(/^1\. Nobody tells you this part/));
    await fireEvent.press(screen.getByRole("button", { name: "Comments" }));
    expect(first()).toHaveProp("accessibilityLabel", expect.stringMatching(/^1\. Nobody tells you this part/));
    // The most-shared post is fourth by views.
    await fireEvent.press(screen.getByRole("button", { name: "Shares" }));
    expect(first()).toHaveProp("accessibilityLabel", expect.stringMatching(/^1\. One more rep/));
  });

  it("exports a CSV", async () => {
    await open("/social/insights/content-performance");
    await screen.findByLabelText("Best time: 6 PM");
    await fireEvent.press(screen.getByRole("link", { name: "Export CSV" }));
    // The web's export is per account: pick one, and the file goes to the share sheet.
    await fireEvent.press(await screen.findByRole("radio", { name: /^Instagram/ }));
    expect(await screen.findByText("instagram-maya.okafor-posts.csv: 2 posts.")).toBeOnTheScreen();
    expect(Sharing.shareAsync).toHaveBeenCalledWith("file:///cache/instagram-maya.okafor-posts.csv", { mimeType: "text/csv", dialogTitle: "instagram-maya.okafor-posts.csv" });
  });

  it("tells a Free account Insights are on paid plans, without selling (BILLING.md)", async () => {
    setMockScenario("subscription", "empty");
    await open("/social/insights/content-performance");
    expect(await screen.findByText("Insights are on paid plans")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "See plans" })).toBeNull();
  });
});

describe("Platforms", () => {
  it("switches platform and flags an account that needs reconnecting", async () => {
    await open("/social/insights/platform-analytics");
    expect(await screen.findByLabelText("Followers: 12.4k, up 5.4%")).toBeOnTheScreen();
    expect(screen.queryByText(/needs reconnecting/)).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: "Instagram" }));
    expect(await screen.findByLabelText("Followers: 5.6k, up 3.3%")).toBeOnTheScreen();
    expect(screen.getByText(/Instagram needs reconnecting/)).toBeOnTheScreen();
  });

  it("shows audience age and top countries", async () => {
    await open("/social/insights/platform-analytics");
    expect(await screen.findByLabelText("18–24: 38%")).toBeOnTheScreen();
    expect(screen.getByLabelText("India: 41%")).toBeOnTheScreen();
  });
});

describe("Chart descriptions", () => {
  it("say which way the line went, for screen readers", () => {
    const fmt = (n: number) => String(n);
    expect(describeTrend([100, 120, 150], fmt)).toBe("rising from 100 to 150");
    expect(describeTrend([150, 120, 100], fmt)).toBe("falling from 150 to 100");
    expect(describeTrend([100, 103, 101], fmt)).toBe("steady around 101");
    expect(describeTrend([], fmt)).toBe("no data yet");
  });
});
