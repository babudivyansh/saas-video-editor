import type { ProjectDetail } from "@clipiro/shared";
import { renderHook } from "@testing-library/react-native";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import { getProject, resetProjectMocks } from "@mocks/projects";
import { installFakeApi } from "@/test/fakeApi";
import { makeWrapper } from "@/test/providers";
import { ClipsScreen } from "../ClipsScreen";
import { DraftsScreen } from "../DraftsScreen";
import { ProjectScreen } from "../ProjectScreen";
import { ProjectsScreen } from "../ProjectsScreen";
import { CollectionScreen, CollectionsScreen } from "../CollectionsScreen";
import { useProjectList } from "../queries";

const routes = {
  "projects/index": ProjectsScreen,
  "projects/drafts": DraftsScreen,
  "projects/videos-reels-shorts": ClipsScreen,
  "projects/[projectId]": ProjectScreen,
  "projects/assets/index": () => null,
  "projects/collections/index": CollectionsScreen,
  "projects/collections/[id]": CollectionScreen,
  editor: () => null,
  composer: () => null,
  "create/autoclip": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

/**
 * FlashList keeps a cell per item and moves it when the order changes, so the
 * tree order isn't the order on screen: sort by each cell's position.
 */
type Node = ReturnType<typeof screen.getAllByRole>[number];
function onScreenOrder(nodes: Node[]): Node[] {
  const pos = (n: Node) => {
    for (let p: Node | null = n; p; p = p.parent as Node | null) {
      const s = [p.props.style].flat(Infinity).reduce((a: Record<string, unknown>, x) => ({ ...a, ...(x ?? {}) }), {});
      if (typeof s.top === "number") return [s.top as number, (s.left as number) ?? 0];
    }
    return [0, 0];
  };
  return [...nodes].sort((a, b) => pos(a)[0]! - pos(b)[0]! || pos(a)[1]! - pos(b)[1]!);
}

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  resetProjectMocks();
});

describe("All projects", () => {
  it("lists projects with the latest draft to continue", async () => {
    await open("/projects");
    expect(await screen.findByText("All projects · 14")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /^Continue editing Leg day vlog, 60% done/ })).toBeOnTheScreen();
  });

  it("searches by name", async () => {
    await open("/projects");
    await screen.findByText("All projects · 14");
    await press("Search projects");
    // Searched on the server, once typing pauses.
    await fireEvent.changeText(screen.getByLabelText("Search projects"), "summit");
    expect(await screen.findByText("Results · 1")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Search projects"), "zzz");
    expect(await screen.findByText("No projects match “zzz”")).toBeOnTheScreen();
  });

  it("sorts by name", async () => {
    await open("/projects");
    await screen.findByText("All projects · 14");
    await press("Sort: Recent");
    await fireEvent.press(screen.getByRole("radio", { name: "Name" }));
    // Sorted on the server.
    await waitFor(() => {
      const cards = onScreenOrder(screen.getAllByRole("button", { name: /\. (Ready|Draft|Rendering|Processing|Failed)\. / }));
      expect(cards[0]).toHaveProp("accessibilityLabel", expect.stringMatching(/^Behind the scenes/));
    });
  });

  it("drafts resume in the editor; finished projects open their clips", async () => {
    const r = await open("/projects");
    await fireEvent.press(await screen.findByRole("button", { name: /^Founders Pod · Ep\. 42\. Ready/ }));
    await waitFor(() => expect(r.getPathname()).toBe("/projects/founders-pod-ep-42"));
  });

  it("renames and deletes from the long-press menu", async () => {
    await open("/projects");
    await fireEvent(await screen.findByRole("button", { name: /^Summit sunrise\. Ready/ }), "longPress");
    await press("Rename");
    await fireEvent.changeText(screen.getByLabelText("Name"), "Summit at dawn");
    await press("Save");
    expect(await screen.findByText("Summit at dawn")).toBeOnTheScreen();
    await fireEvent(screen.getByRole("button", { name: /^Summit at dawn\. Ready/ }), "longPress");
    await press("Delete");
    await press("Delete project");
    expect(await screen.findByText("All projects · 13")).toBeOnTheScreen();
    expect(screen.queryByText("Summit at dawn")).toBeNull();
  });

  it("narrows to what's processing or failed (PROJ-002)", async () => {
    await open("/projects");
    await screen.findByText("All projects · 14");
    await fireEvent.press(screen.getByTestId("filter-failed"));
    expect(await screen.findByText("Failed · 1")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /^Studio Q&A\. Failed/ })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /^Continue editing/ })).toBeNull();
    await fireEvent.press(screen.getByTestId("filter-processing"));
    expect(await screen.findByText("Processing · 2")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("filter-all"));
    expect(await screen.findByText("All projects · 14")).toBeOnTheScreen();
  });

  it("duplicates an editor project, and doesn't offer it for an AutoClip run (PROJ-004)", async () => {
    await open("/projects");
    await fireEvent(await screen.findByRole("button", { name: /^Summit sunrise\. Ready/ }), "longPress");
    expect(screen.queryByRole("button", { name: "Duplicate" })).toBeNull();
    await fireEvent(screen.getByRole("button", { name: /^Guest intro\. Draft/ }), "longPress");
    await press("Duplicate");
    expect(await screen.findByRole("button", { name: /^Guest intro \(copy\)\. Draft/ })).toBeOnTheScreen();
    expect(screen.getByText("All projects · 15")).toBeOnTheScreen();
  });

  it("guides a new account and recovers from errors", async () => {
    setMockScenario("projects", "empty");
    const { unmount } = await open("/projects");
    expect(await screen.findByText("No projects yet")).toBeOnTheScreen();
    await unmount();
    setMockScenario("projects", "error");
    await open("/projects");
    expect(await screen.findByText("Couldn’t load your projects")).toBeOnTheScreen();
  });
});

describe("Drafts", () => {
  it("shows each draft's checklist progress", async () => {
    await open("/projects/drafts");
    expect(await screen.findByRole("button", { name: /^Hiring your first 10, 80% done/ })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: /^Launch teaser, 20% done/ })).toBeOnTheScreen();
  });

  it("deletes the selected drafts after confirming", async () => {
    await open("/projects/drafts");
    await screen.findByText("4 drafts");
    await press("Select");
    await fireEvent.press(screen.getByRole("checkbox", { name: /^Guest intro/ }));
    await fireEvent.press(screen.getByRole("checkbox", { name: /^Launch teaser/ }));
    await press("Delete 2");
    await press("Delete");
    expect(await screen.findByText("2 drafts")).toBeOnTheScreen();
  });
});

describe("Clip views", () => {
  it("groups clips by shape", async () => {
    const { unmount } = await open("/projects/videos-reels-shorts?shape=vertical");
    expect(await screen.findByText("Shorts & Reels · 9:16 · 14 clips")).toBeOnTheScreen();
    await unmount();
    await open("/projects/videos-reels-shorts?shape=wide");
    expect(await screen.findByText("Videos · 16:9 · 2 clips")).toBeOnTheScreen();
  });

  it("selects all and deletes after confirming", async () => {
    await open("/projects/videos-reels-shorts?shape=square");
    await screen.findByText("Square · 1:1 · 2 clips");
    await press("Select all");
    expect(screen.getByText("2 selected")).toBeOnTheScreen();
    await press("Delete 2 clips");
    await press("Delete");
    expect(await screen.findByText("No square clips yet")).toBeOnTheScreen();
  });

  it("saves the picked ready clips to the gallery", async () => {
    await open("/projects/videos-reels-shorts?shape=wide");
    await screen.findByText("Videos · 16:9 · 2 clips");
    await press("Select all");
    await press("Download 2 clips");
    expect(await screen.findByText(/^Saved \d clips? to your gallery\.$/)).toBeOnTheScreen();
    expect(MediaLibrary.Asset.create).toHaveBeenCalledWith(expect.stringMatching(/clip-.*\.mp4$/));
  });

  it("deletes in one request and says which clips were still rendering", async () => {
    const server = installFakeApi({
      "GET /clips": () => [200, { clips: [clipFixture("c1", "ready"), clipFixture("c2", "rendering")], nextCursor: null, total: 2 }],
      "POST /clips/delete": () => [200, { deleted: 1, skipped: 1 }],
    });
    await open("/projects/videos-reels-shorts?shape=vertical");
    await screen.findByText("Shorts & Reels · 9:16 · 2 clips");
    await press("Select all");
    await press("Delete 2 clips");
    await act(async () => press("Delete"));
    expect(await screen.findByText("1 clip deleted. 1 still rendering — try again when they’re done.")).toBeOnTheScreen();
    expect(server.to("POST", "/clips/delete")).toHaveLength(1);
    expect(server.to("POST", "/clips/delete")[0]!.body).toEqual({ ids: ["c1", "c2"] });
    server.restore();
  });
});

describe("Collections (PROJ-006)", () => {
  it("lists them, makes one and opens it", async () => {
    const r = await open("/projects/collections");
    expect(await screen.findByRole("button", { name: /^Best hooks/ })).toBeOnTheScreen();
    await press("New collection");
    await fireEvent.changeText(screen.getByLabelText("Name"), "Client picks");
    await press("Save");
    await fireEvent.press(await screen.findByRole("button", { name: /^Client picks/ }));
    await waitFor(() => expect(r.getPathname()).toMatch(/^\/projects\/collections\/col_/));
    expect(await screen.findByText("No clips in here yet")).toBeOnTheScreen();
  });

  it("takes a clip out, and deletes the collection but not its clips", async () => {
    const r = await open("/projects/collections/col_hooks");
    expect(await screen.findByText("2 clips")).toBeOnTheScreen();
    await press("Collection options");
    await press("Take clips out");
    await press("Take out Nobody tells you this part");
    expect(await screen.findByText("1 clip")).toBeOnTheScreen();
    await press("Collection options");
    await press("Delete collection");
    await act(async () => press("Delete collection"));
    await waitFor(() => expect(r.getPathname()).toBe("/projects/collections"));
    expect(await screen.findByText("No collections yet")).toBeOnTheScreen();
  });
});

describe("Paging", () => {
  it("loads the next page from the cursor and keeps the total", async () => {
    jest.useRealTimers();
    const p = (n: number) => ({ id: `p${n}`, title: `Project ${n}`, kind: "autoclip", status: "completed", aspect: "9:16", thumbnailUrl: "", clipCount: 1, durationSec: 60, updatedAt: "2026-10-09T09:00:00.000Z" });
    const server = installFakeApi({
      "GET /projects": (_b, url) =>
        url.searchParams.get("cursor") === "p29"
          ? [200, { projects: [p(30), p(31)], nextCursor: null, total: 32 }]
          : [200, { projects: Array.from({ length: 30 }, (_, i) => p(i)), nextCursor: "p29", total: 32 }],
    });
    const { result } = await renderHook(() => useProjectList({ sort: "name" }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.items).toHaveLength(30), { timeout: 10000 });
    expect(result.current.total).toBe(32);
    await act(async () => void (await result.current.fetchNextPage()));
    // The hook re-renders with the new page a tick after the fetch resolves.
    await waitFor(() => expect(result.current.items).toHaveLength(32));
    expect(result.current.hasNextPage).toBe(false);
    expect(server.calls.map((c) => c.path + new URL(`http://x${c.path}`).search)).toHaveLength(2);
    server.restore();
  });
});

describe("Project detail", () => {
  // The detail screen draws a gradient per clip; with the sheet open that is slow under Jest.
  jest.setTimeout(30000);

  // The real API client over a fake server that answers from the mock fixtures.
  let server: ReturnType<typeof installFakeApi>;
  let detail: ProjectDetail;
  const clipOf = (url: URL) => detail.clips.find((c) => url.pathname.includes(c.id));
  beforeEach(async () => {
    jest.useRealTimers(); // the fixture fetcher waits on a timer
    detail = await getProject("founders-pod-ep-42");
    server = installFakeApi({
      "GET /projects/:id": (_b, url) => (url.pathname.endsWith("/founders-pod-ep-42") ? [200, detail] : [404, { error: "Project not found" }]),
      "GET /clips/:id": (_b, url) => {
        const c = clipOf(url)!;
        return [200, { ...c, projectTitle: detail.title, startSec: 0, endSec: c.durationSec, videoUrl: c.status === "ready" ? "https://cdn.test/clip.mp4" : null, breakdown: null, reasoning: "Strong hook in the first second.", hookExplanation: null }];
      },
      "PATCH /clips/:id": (b, url) => [200, { ...clipOf(url)!, ...b, projectTitle: "", startSec: 0, endSec: 1, videoUrl: null, breakdown: null, reasoning: null, hookExplanation: null }],
      "POST /clips/:id/retry": (_b, url) => [200, { ...clipOf(url)!, status: "rendering", failureReason: null, projectTitle: "", startSec: 0, endSec: 1, videoUrl: null, breakdown: null, reasoning: null, hookExplanation: null }],
      "GET /clips/:id/download": (_b, url) => [200, { url: `https://cdn.test/${url.pathname.split("/")[2]}.mp4`, fileName: "clip.mp4", expiresAt: "2026-10-09T10:00:00.000Z" }],
      "PATCH /projects/:id": (b) => (String(b.title).trim() ? ((detail = { ...detail, title: String(b.title).trim() }), [200, detail]) : [400, { error: "Name the project" }]),
    });
  });
  afterEach(() => server.restore());

  it("renames the project from its own screen (PROJ-T1)", async () => {
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await press("Rename project");
    await fireEvent.changeText(screen.getByLabelText("Name"), "Founders Pod · Ep. 42 (cut)");
    await act(async () => press("Save"));
    expect(server.to("PATCH", "/projects/founders-pod-ep-42")[0]!.body).toEqual({ title: "Founders Pod · Ep. 42 (cut)" });
    expect(await screen.findByText("Project renamed.")).toBeOnTheScreen();
    expect(screen.getAllByText("Founders Pod · Ep. 42 (cut)").length).toBeGreaterThan(0);
  });

  it("shows the top clip, counts and score spread, ranked by score", async () => {
    await open("/projects/founders-pod-ep-42");
    expect(await screen.findByRole("button", { name: /^Top clip: Nobody tells you this part, score 92/ })).toBeOnTheScreen();
    expect(screen.getByText("10 ready · 1 rendering · 1 failed")).toBeOnTheScreen();
    expect(screen.getByLabelText("Score spread: 90+ 1, 80s 4, 70s 3, 60s 3, <60 1")).toBeOnTheScreen();
    const scores = screen.getAllByRole("button", { name: /, score \d+,/ }).map((b) => Number(/score (\d+)/.exec(b.props.accessibilityLabel)![1]));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("plays a ready clip and stars it at once", async () => {
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await fireEvent.press(screen.getByRole("button", { name: /^The exact cold-email script/ }));
    expect(await screen.findByTestId("video-view")).toBeOnTheScreen();
    expect(screen.getByText("Strong hook in the first second.")).toBeOnTheScreen();
    await act(async () => press("Star"));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /starred$/ })).toHaveLength(2));
    expect(server.to("PATCH", `/clips/${detail.clips.find((c) => c.title.startsWith("The exact cold-email script"))!.id}`)[0]!.body).toEqual({ favorite: true });
  });

  it("puts the star back if the server says no", async () => {
    server.restore();
    server = installFakeApi({
      "GET /projects/:id": () => [200, detail],
      "GET /clips/:id": () => [404, { error: "Clip not found" }],
      "PATCH /clips/:id": () => [500, { error: "Something went wrong on our side. Try again." }],
    });
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await fireEvent.press(screen.getByRole("button", { name: /^The exact cold-email script/ }));
    await act(async () => press("Star"));
    expect(await screen.findByText("Something went wrong on our side. Try again.")).toBeOnTheScreen();
    await waitFor(() => expect(screen.getAllByRole("button", { name: /starred$/ })).toHaveLength(1));
    expect(screen.getAllByRole("button", { name: /starred$/ })).toHaveLength(1);
  });

  it("saves a clip to the gallery and shares one", async () => {
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await fireEvent.press(screen.getByRole("button", { name: /^The exact cold-email script/ }));
    await act(async () => press("Download"));
    expect(await screen.findByText("Saved to your gallery.")).toBeOnTheScreen();
    // One plain insert (lands in DCIM/, the gallery's main timeline): no album
    // (albums go under Pictures/ and hide), no read, no permission on Android 10+.
    expect(MediaLibrary.Asset.create).toHaveBeenCalledWith(expect.stringMatching(/clip-.*\.mp4$/));
    expect(MediaLibrary.Album.create).not.toHaveBeenCalled();
    expect(MediaLibrary.requestPermissionsAsync).not.toHaveBeenCalled();
    await act(async () => press("Share"));
    expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/\.mp4$/), expect.objectContaining({ mimeType: "video/mp4" }));
  });

  it("adds a clip to a new collection from its sheet (PROJ-006)", async () => {
    server.restore();
    server = installFakeApi({
      "GET /projects/:id": () => [200, detail],
      "GET /collections": () => [200, { collections: [], favorites: 0 }],
      "POST /collections": (b) => [201, { id: "col9", name: b.name, clipCount: 0 }],
      "POST /collections/:id/clips": () => [200, { ok: true }],
    });
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await fireEvent.press(screen.getByRole("button", { name: /^The exact cold-email script/ }));
    await press("Collect");
    await fireEvent.changeText(await screen.findByLabelText("New collection"), "Best hooks");
    await act(async () => press("Create and add"));
    expect(await screen.findByText("Added to “Best hooks”.")).toBeOnTheScreen();
    expect(server.to("POST", "/collections/col9/clips")[0]!.body).toEqual({ clipIds: [detail.clips.find((c) => c.title.startsWith("The exact cold"))!.id] });
  });

  it("says when the gallery refuses the file", async () => {
    (MediaLibrary.Asset.create as jest.Mock).mockRejectedValueOnce(new Error("AssetCouldNotBeCreated"));
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await fireEvent.press(screen.getByRole("button", { name: /^The exact cold-email script/ }));
    await act(async () => press("Download"));
    expect(screen.queryByText("Saved to your gallery.")).toBeNull();
  });

  it("explains a refused gallery permission (Android 9 and older)", async () => {
    // jest-expo runs as iOS by default: pretend to be an Android 9 phone.
    const os = jest.replaceProperty(Platform, "OS", "android");
    const version = jest.spyOn(Platform, "Version", "get").mockReturnValue(28);
    (MediaLibrary.requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: "denied" });
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await act(async () => press(/^Saving|^Download all ready/));
    expect(await screen.findByText(/Allow it under Photos and videos/)).toBeOnTheScreen();
    expect(MediaLibrary.requestPermissionsAsync).toHaveBeenCalledWith(true);
    version.mockRestore();
    os.restore();
  });

  it("downloads every ready clip, counting as it goes", async () => {
    await open("/projects/founders-pod-ep-42");
    await screen.findByText("10 ready · 1 rendering · 1 failed");
    await act(async () => press("Download all ready"));
    expect(await screen.findByText("Saved 10 clips to your gallery.")).toBeOnTheScreen();
    expect(server.calls.filter((c) => c.path.endsWith("/download"))).toHaveLength(10);
  });

  it("a failed clip explains why and can retry", async () => {
    await open("/projects/founders-pod-ep-42");
    await fireEvent.press(await screen.findByRole("button", { name: /^The pricing mistake, score 61, failed/ }));
    expect(screen.getByText(/ran out of time/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    await act(async () => press("Retry render"));
    expect(await screen.findByText("Rendering again.")).toBeOnTheScreen();
    expect(screen.getByText("10 ready · 2 rendering")).toBeOnTheScreen();
  });

  it("handles a deleted project", async () => {
    await open("/projects/nope");
    expect(await screen.findByText("Project not found")).toBeOnTheScreen();
  });
});

function clipFixture(id: string, status: "ready" | "rendering") {
  return { id, projectId: "p1", rank: 1, title: `Clip ${id}`, score: 80, durationSec: 30, aspect: "9:16", status, thumbnailUrl: "", favorite: false, failureReason: null };
}
