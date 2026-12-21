// @vitest-environment jsdom
//
// Clipiro AI's chat on the web: a reply streaming in, stopping, failing and
// retrying, the cards, reporting, and the ways in staying hidden while it's off.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { AssistantStreamEvent } from "@clipiro/shared";
import en from "@/messages/en.json";

type Item = { id: string; file: File; status: string; progress: number; error?: string; planLimit?: boolean; asset?: { id: string } };
const up = vi.hoisted(() => ({ items: [] as Item[], set: (_: Item[]) => {}, addFiles: vi.fn(), cancel: vi.fn(), dismiss: vi.fn(), retry: vi.fn() }));
vi.mock("@/app/dashboard/assets/hooks/useUploadQueue", async () => {
  const { useState } = await import("react");
  return {
    useUploadQueue: () => {
      const [items, set] = useState<Item[]>([]);
      up.set = set;
      return { ...up, items };
    },
  };
});
vi.mock("@/lib/autoclip-source", async (real) => ({ ...(await real<object>()), readVideoDuration: vi.fn(async (f: File) => (f.name.startsWith("long") ? 99 * 3600 : 600)) }));
const h = vi.hoisted(() => ({ refresh: vi.fn(), user: { assistant: true } as { assistant?: boolean; tier?: string }, path: "/dashboard", paid: false, openBilling: vi.fn(), openPlans: vi.fn(), refreshUser: vi.fn() }));
vi.mock("@/app/components/AuthContext", () => ({ useAuth: () => ({ user: h.user, token: "t", refreshUser: h.refreshUser }) }));
vi.mock("next/navigation", () => ({ usePathname: () => h.path, useRouter: () => ({ push: vi.fn(), refresh: h.refresh }) }));
vi.mock("@/app/components/billing/BillingOverlayContext", () => ({ useBillingOverlay: () => ({ openBilling: h.openBilling }), useOpenPlans: () => h.openPlans }));
vi.mock("@/app/components/usePlanSummary", () => ({ usePlanSummary: () => ({ hasActivePlan: h.paid }) }));
// React.lazy instead: loading ChatView inside this factory would wait on itself.
vi.mock("next/dynamic", async () => {
  const { createElement, lazy, Suspense } = await import("react");
  return {
    default: (load: () => Promise<React.ComponentType<object>>) => {
      const Lazy = lazy(async () => ({ default: await load() }));
      return function Dynamic(props: object) {
        return createElement(Suspense, { fallback: null }, createElement(Lazy, props));
      };
    },
  };
});

const { AssistantProvider, aboutFromUrl, useAssistant } = await import("./AssistantContext");
const { ChatView } = await import("./ChatView");
const { AskAssistantBar, AskAssistantButton } = await import("./AskAssistant");

const at = "2026-12-14T06:00:00.000Z";
const saved = (id: string, role: "user" | "assistant", text: string, cards?: object[]) => ({ id, role, text, createdAt: at, ...(cards ? { cards } : {}) }) as never;
/** A reply the test feeds by hand, one event at a time. */
function reply() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c) });
  return {
    body,
    push: (e: AssistantStreamEvent) => ctl.enqueue(new TextEncoder().encode(`${JSON.stringify(e)}\n`)),
    end: () => ctl.close(),
    break: () => ctl.error(new Error("gone")),
  };
}
let history: object;
let post: (init: RequestInit) => Response | Promise<Response>;
const sent: { text: string; about?: unknown }[] = [];
const calls: string[] = [];

beforeEach(() => {
  h.user = { assistant: true };
  h.path = "/dashboard";
  h.paid = false;
  vi.clearAllMocks();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  sent.length = calls.length = 0;
  history = { messages: [], remaining: 20, limit: 20 };
  post = () => new Response(null, { status: 500 });
  window.matchMedia = ((q: string) => ({ matches: false, media: q })) as never;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? "GET"} ${url.split("?")[0]}`);
    if (url.includes("/reports")) return Response.json({ ok: true });
    if (init.method === "DELETE") {
      history = { messages: [], remaining: 20, limit: 20 };
      return Response.json({ ok: true });
    }
    if (init.method !== "POST") return Response.json(history);
    sent.push(JSON.parse(init.body as string));
    return post(init);
  }));
});

const ui = (children: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ Assistant: en.Assistant, Common: en.Common, SettingsNotifications: en.SettingsNotifications }} timeZone="UTC">
      <AssistantProvider>{children}</AssistantProvider>
    </NextIntlClientProvider>,
  );
const box = () => screen.findByRole("textbox", { name: "Message Clipiro AI" });

describe("the chat", () => {
  it("sends with Enter, streams the reply in, and reads the finished one out once", async () => {
    const r = reply();
    post = () => new Response(r.body);
    ui(<ChatView />);
    await userEvent.type(await box(), "best hooks{Enter}");
    expect(sent).toEqual([{ text: "best hooks" }]);
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    r.push({ type: "user", message: saved("m1", "user", "best hooks") });
    r.push({ type: "status", label: "Finding the strongest hooks…" });
    expect(await screen.findByText("Finding the strongest hooks…")).toBeInTheDocument();
    r.push({ type: "text", delta: "Your **best** " });
    r.push({ type: "card", card: { type: "hooks", projectId: "p1", projectTitle: "Ep. 42", clips: [{ id: "c1", title: "Nobody tells you", score: 92, durationSec: 41, thumbnailUrl: null }] } });
    expect(await screen.findByText("best")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review clips" })).toHaveAttribute("href", "/dashboard/projects/p1");
    expect(screen.getByRole("link", { name: /Nobody tells you/ })).toHaveAttribute("href", "/dashboard/projects/p1?preview=c1");

    const live = document.querySelector("[aria-live=polite]")!;
    expect(live).toBeEmptyDOMElement();
    r.push({ type: "done", message: saved("m2", "assistant", "Your **best** hook is first."), remaining: 19 });
    r.end();
    await waitFor(() => expect(live).toHaveTextContent("hook is first."));
    expect(await screen.findByText("19 messages left today")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
  });

  it("keeps a new line on Shift+Enter", async () => {
    ui(<ChatView />);
    await userEvent.type(await box(), "one{Shift>}{Enter}{/Shift}two");
    expect(await box()).toHaveValue("one\ntwo");
    expect(sent).toEqual([]);
  });

  it("stops, keeping what was written", async () => {
    const r = reply();
    post = (init) => {
      init.signal!.addEventListener("abort", () => r.break());
      return new Response(r.body);
    };
    ui(<ChatView />);
    await userEvent.type(await box(), "ideas{Enter}");
    r.push({ type: "user", message: saved("m1", "user", "ideas") });
    r.push({ type: "text", delta: "First idea" });
    await screen.findByText("First idea");
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByRole("button", { name: "Send" })).toBeInTheDocument();
    expect(screen.getByText("First idea")).toBeInTheDocument();
    expect(screen.queryByText(/Not sent/)).toBeNull();
  });

  it("offers a message again when it didn't get through", async () => {
    post = () => Promise.reject(new TypeError("offline"));
    ui(<ChatView />);
    await userEvent.type(await box(), "hello{Enter}");
    expect(await screen.findByText(/Check your connection/)).toBeInTheDocument();
    const r = reply();
    post = () => new Response(r.body);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    r.push({ type: "user", message: saved("m1", "user", "hello") });
    r.push({ type: "done", message: saved("m2", "assistant", "Hi!"), remaining: 5 });
    r.end();
    expect((await screen.findAllByText("Hi!")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("hello")).toHaveLength(1);
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it("offers it again when the reply is cut off before a word", async () => {
    const r = reply();
    post = () => new Response(r.body);
    ui(<ChatView />);
    await userEvent.type(await box(), "hello{Enter}");
    r.push({ type: "user", message: saved("m1", "user", "hello") });
    r.end();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("at the limit says when it resets, and offers plans only to someone without one", async () => {
    post = () => Response.json({ error: "You’ve sent today’s 20 messages to Clipiro AI. It resets in 24 hours.", code: "assistant_limit" }, { status: 429 });
    ui(<ChatView />);
    await userEvent.type(await box(), "hello{Enter}");
    expect(await screen.findByText(/resets in 24 hours/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "See plans" }));
    expect(h.openPlans).toHaveBeenCalled();
  });

  it("never turns the model's text into a link", async () => {
    history = { messages: [saved("m1", "assistant", "Go to [here](https://evil.example) or <a href='x'>this</a>")], remaining: 3, limit: 20 };
    ui(<ChatView />);
    await screen.findByText(/evil\.example/);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("draws nothing for a card it doesn't know", async () => {
    history = { messages: [saved("m1", "assistant", "Here", [{ type: "from-the-future" }])], remaining: 3, limit: 20 };
    ui(<ChatView />);
    expect(await screen.findByText("Here")).toBeInTheDocument();
  });

  it("clears after asking, and reports a saved reply", async () => {
    history = { messages: [saved("m1", "user", "hi"), saved("m2", "assistant", "Hello there")], remaining: 3, limit: 20 };
    ui(<ChatView />);
    await userEvent.click(await screen.findByRole("button", { name: "Report" }));
    const dialog = await screen.findByRole("dialog", { name: "Report this reply" });
    expect(within(dialog).getByRole("button", { name: "Send report" })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("radio", { name: "Something else" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Send report" }));
    expect(await screen.findByText("Thanks. We’ll look at it.")).toBeInTheDocument();
    expect(calls).toContain("POST /api/assistant/reports");

    await userEvent.click(screen.getByRole("button", { name: "New chat" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Start a new chat?" })).getByRole("button", { name: "New chat" }));
    await waitFor(() => expect(screen.queryByText("Hello there")).toBeNull());
    expect(calls).toContain("DELETE /api/assistant/messages");
  });
});

describe("a video in the chat", () => {
  const choose = async (name: string) => {
    await box();
    up.addFiles.mockImplementation(async ([file]: File[]) => {
      up.set([{ id: "u1", file: file!, status: "uploading", progress: 40 }]);
      return ["u1"];
    });
    const file = new File(["x"], name, { type: "video/mp4" });
    await userEvent.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, file);
    return file;
  };

  it("uploads, waits for it, then sends it on its own", async () => {
    post = () => new Promise(() => {});
    ui(<ChatView />);
    const file = await choose("ep42.mp4");
    expect(await screen.findByText("Uploading… 40%")).toBeInTheDocument();
    await userEvent.type(await box(), "only the funny parts{Enter}");
    expect(sent).toEqual([]); // nothing to talk about yet
    expect(await box()).toHaveValue("only the funny parts");
    await act(async () => up.set([{ id: "u1", file, status: "done", progress: 100, asset: { id: "a9" } }]));
    await userEvent.clear(await box());
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(sent).toEqual([{ text: "Make Shorts from this video", about: { kind: "asset", id: "a9" } }]);
    expect(screen.queryByText("ep42.mp4")).toBeNull();
    expect(up.cancel).not.toHaveBeenCalled();
  });

  it("refuses one the plan can't take before uploading any of it, and offers plans", async () => {
    h.user = { assistant: true, tier: "free" };
    ui(<ChatView />);
    await choose("long.mp4");
    expect(await screen.findByRole("alert")).toHaveTextContent(/over 30 min/);
    expect(up.addFiles).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "See plans" }));
    expect(h.openPlans).toHaveBeenCalled();
  });

  it("stops the upload when it's taken off the message", async () => {
    ui(<ChatView />);
    await choose("ep42.mp4");
    await userEvent.click(await screen.findByRole("button", { name: "Remove the video" }));
    expect(up.cancel).toHaveBeenCalledWith("u1");
    expect(screen.queryByText("ep42.mp4")).toBeNull();
  });

  it("offers what suits the account", async () => {
    history = { messages: [], remaining: 20, limit: 20, suggestions: ["upload", "link", "how"] };
    ui(<ChatView />);
    const pick = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    await userEvent.click(await screen.findByRole("button", { name: "Upload a video to make Shorts from" }));
    expect(pick).toHaveBeenCalled();
    pick.mockRestore();
    await userEvent.click(screen.getByRole("button", { name: "Make Shorts from a link" }));
    expect(await box()).toHaveValue("Make Shorts from this link: ");
    expect(sent).toEqual([]);
  });
});

describe("cards", () => {
  const show = async (...cards: object[]) => {
    history = { messages: [saved("m1", "assistant", "Here", cards)], remaining: 3, limit: 20 };
    ui(<ChatView />);
    await screen.findByText("Here");
  };

  it("hand a caption to the composer without putting it in the address", async () => {
    await show({ type: "caption", clipId: "c1", caption: "Say it", hashtags: ["#a", "#b"] });
    const link = screen.getByRole("link", { name: "Post it" });
    expect(link).toHaveAttribute("href", "/dashboard/social-tracker/new?clip=c1");
    link.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(link);
    expect(JSON.parse(sessionStorage.getItem("clipiro:composerSeed")!)).toEqual({ caption: "Say it", hashtags: ["#a", "#b"] });
  });

  it("open billing in place, and help in a new tab", async () => {
    await show({ type: "links", items: [{ kind: "page", label: "Top up", href: "/dashboard?billing=1&tab=topup" }, { kind: "help", label: "How credits work", href: "/help/how-credits-work" }] });
    await userEvent.click(screen.getByRole("button", { name: /Top up/ }));
    expect(h.openBilling).toHaveBeenCalledWith({ tab: "topup", view: undefined });
    expect(screen.getByRole("link", { name: /How credits work/ })).toHaveAttribute("target", "_blank");
  });

  it("list posts with their state, and connect an account through the platform's own sign-in", async () => {
    await show(
      { type: "posts", items: [{ id: "p1", title: "Funding truth", provider: "youtube", account: "My channel", status: "scheduled", at: "2027-01-08T13:00:00.000Z", thumbnailUrl: null, permalink: null }, { id: "p2", title: "Day one", provider: "instagram", account: "me", status: "your_turn", at: null, thumbnailUrl: null, permalink: null }] },
      { type: "links", items: [{ kind: "connect", label: "Connect YouTube", href: "/api/social/connect/youtube?back=assistant" }] },
    );
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("Your turn")).toBeInTheDocument();
    expect(screen.getByText(/YouTube · My channel · Fri, Jan 8/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open posts" })).toHaveAttribute("href", "/dashboard/social-tracker/posts");
    const go = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign: go });
    const plain = fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (url.startsWith("/api/social/connect/") ? Response.json({ url: "https://accounts.google.com/o/oauth2/auth?x=1" }) : plain(url, init))));
    await userEvent.click(screen.getByRole("button", { name: /Connect YouTube/ }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?x=1"));
    vi.unstubAllGlobals();
  });

  it("show real numbers with their change, a line of views and posts", async () => {
    await show({
      type: "stats", days: 30, accounts: ["YouTube · Founders Pod"],
      tiles: [{ metric: "views", value: 48210, deltaPct: 12.5 }, { metric: "engagementRate", value: 4.27, deltaPct: -3 }],
      series: [{ date: "2026-12-01", value: 10 }, { date: "2026-12-02", value: 30 }],
      posts: [{ id: "s1", title: "Funding truth", provider: "youtube", views: 1500, engagementRate: 6.1, thumbnailUrl: null, permalink: "https://youtu.be/x", publishedAt: null }],
    });
    expect(screen.getByText("Last 30 days, compared with the 30 before")).toBeInTheDocument();
    expect(screen.getByText("48.2K")).toBeInTheDocument();
    expect(screen.getByText(/▲ 12.5%/)).toHaveClass("text-success");
    expect(screen.getByText("4.3%")).toBeInTheDocument(); // as the Social Tracker shows it
    expect(screen.getByText(/▼ 3.0%/)).toHaveClass("text-error");
    expect(screen.getByRole("img", { name: "Views a day, last 30 days" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Funding truth/ })).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("show the balance", async () => {
    await show({ type: "balance", plan: "Creator", minutes: 1212, credits: 38, week: { minutes: 47, credits: 9 }, creditsByTool: [{ label: "Voiceover", credits: 14 }] });
    expect(screen.getByText("1,212")).toBeInTheDocument();
    expect(screen.getByText("47 used in the last 7 days")).toBeInTheDocument();
  });
});

describe("action cards", () => {
  const action = (over: object = {}) => ({
    id: "act1", kind: "deleteClips", title: "Delete 2 clips for good", name: null, danger: true, status: "pending",
    items: [{ id: "c1", label: "First clip", detail: "Ep. 42" }, { id: "c2", label: "Second clip" }],
    href: "/dashboard/projects", undoable: false, progress: null, short: null, notice: null, ...over,
  });
  const pressed: { url: string; body: unknown }[] = [];
  let answer: () => Response;
  const show = async (a: object, name = /Delete|Rename|Archive|Start/) => {
    pressed.length = 0;
    history = { messages: [saved("m1", "assistant", "Here", [{ type: "action", action: a }])], remaining: 3, limit: 20 };
    const plain = fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      if (!url.includes("/actions/")) return plain(url, init);
      pressed.push({ url, body: init.body ? JSON.parse(init.body as string) : undefined });
      return answer();
    }));
    ui(<ChatView />);
    return screen.findByRole("region", { name });
  };

  it("wait for the button, drop a row, and send only what's left, once", async () => {
    let go!: (r: Response) => void;
    answer = () => undefined as never;
    const card = await show(action());
    const slow = new Promise<Response>((r) => (go = r));
    answer = () => slow as never;
    expect(within(card).getByText(/Nothing happens until you press/)).toBeInTheDocument();
    expect(within(card).getByText("This can’t be undone.")).toBeInTheDocument();
    expect(pressed).toEqual([]);

    await userEvent.click(within(card).getByRole("button", { name: "Leave out Second clip" }));
    expect(within(card).queryByText("Second clip")).toBeNull();
    expect(screen.getByRole("region", { name: "Delete 1 clip" })).toBeInTheDocument();
    const button = within(card).getByRole("button", { name: "Delete for good" });
    await userEvent.dblClick(button);
    expect(button).toBeDisabled();
    expect(pressed).toEqual([{ url: "/api/assistant/actions/act1/confirm", body: { items: ["c1"] } }]);
    go(Response.json({ action: action({ status: "done", items: [{ id: "c1", label: "First clip", state: "done" }] }) }));
    expect(await within(card).findByText("Done")).toBeInTheDocument();
    expect(within(card).queryByRole("button")).toBeNull(); // nothing to press any more, and no Undo
  });

  it("cancel", async () => {
    answer = () => Response.json({ action: action({ status: "cancelled" }) });
    const card = await show(action());
    await userEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    expect(await within(card).findByText("Cancelled. Nothing was changed.")).toBeInTheDocument();
    expect(pressed[0]!.url).toMatch(/cancel$/);
  });

  it("ask again when something changed, and say what didn't work", async () => {
    answer = () => Response.json({ action: action({ notice: "changed", items: [{ id: "c1", label: "Renamed clip" }] }) });
    const card = await show(action());
    await userEvent.click(within(card).getByRole("button", { name: "Delete for good" }));
    expect(await within(card).findByText(/Something has changed/)).toBeInTheDocument();
    expect(within(card).getByText("Renamed clip")).toBeInTheDocument();
    answer = () => Response.json({ action: action({ status: "done", items: [{ id: "c1", label: "A", state: "done" }, { id: "c2", label: "B", state: "skipped", note: "busy" }] }) });
    await userEvent.click(within(card).getByRole("button", { name: "Delete for good" }));
    expect(await within(card).findByText("1 of 2 done")).toBeInTheDocument();
    expect(within(card).getByText(/Still working on it/)).toBeInTheDocument();
  });

  it("undo a small change", async () => {
    const renamed = (over: object) => action({ kind: "renameProject", title: 'Rename project to "New"', name: "New", danger: false, items: [{ id: "p1", label: "Old", state: "done" }], href: null, ...over });
    answer = () => Response.json({ action: renamed({ status: "undone" }) });
    const card = await show(renamed({ status: "done", undoable: true }));
    expect(card).toHaveAccessibleName("Rename the project to “New”");
    await userEvent.click(within(card).getByRole("button", { name: "Undo" }));
    expect(await within(card).findByText("Undone")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("keep the button when the press didn't get through", async () => {
    answer = () => { throw new TypeError("offline"); };
    const card = await show(action());
    await userEvent.click(within(card).getByRole("button", { name: "Delete for good" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("Couldn’t reach Clipiro");
    expect(within(card).getByRole("button", { name: "Delete for good" })).toBeEnabled();
  });

  it("show the price, and Top up instead when there isn't enough; English when it doesn't know the kind", async () => {
    const card = await show(action({ kind: "fromTheFuture", title: "Start AutoClip", danger: false, items: [{ id: "v", label: "Ep. 42", cost: { minutes: 59 } }], short: { unit: "minutes", need: 59, have: 12 } }));
    expect(card).toHaveAccessibleName("Start AutoClip");
    expect(within(card).getByText("Total: 59 Clip Minutes")).toBeInTheDocument();
    expect(within(card).getByText("This needs 59 Clip Minutes and you have 12.")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Go ahead" })).toBeNull();
    await userEvent.click(within(card).getByRole("button", { name: "Top up" }));
    expect(h.openBilling).toHaveBeenCalledWith({ tab: "topup", view: undefined });
  });

  const run = (over: object = {}) => action({ kind: "makeClips", title: "Make clips with AutoClip", danger: false, href: null, items: [{ id: "v", label: "Ep. 42.mp4", cost: { minutes: 59 }, facts: [{ key: "clips", value: "8" }, { key: "captions", value: "Clean" }] }], ...over });

  it("show a run's settings and price, and start it", async () => {
    answer = () => Response.json({ action: run({ status: "running", progress: 3, stage: "importing" }) });
    const card = await show(run(), /Make clips/);
    expect(within(card).getByText("Captions").nextSibling).toHaveTextContent("Clean");
    expect(within(card).getByText("Total: 59 Clip Minutes")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Start" }));
    expect(pressed[0]!.body).toEqual({ items: ["v"] });
    expect(await within(card).findByText(/Getting the video… You can leave/)).toBeInTheDocument();
    expect(h.refreshUser).toHaveBeenCalledTimes(1); // the balance in the header
  });

  it("offer credits for missing minutes, and send the figure that was on the button", async () => {
    answer = () => Response.json({ action: run({ status: "running", progress: 3 }) });
    const card = await show(run({ short: { unit: "minutes", need: 59, have: 41, gapCredits: 6 } }), /Make clips/);
    expect(within(card).getByRole("button", { name: "Top up" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Start" })).toBeNull();
    await userEvent.click(within(card).getByRole("button", { name: "Use 41 minutes and 6 credits" }));
    expect(pressed[0]!.body).toEqual({ items: ["v"], gapCredits: 6 });
  });

  it("end with the clips, or with the reason in the server's words", async () => {
    const result = { projectId: "p1", projectTitle: "Ep. 42", clips: [{ id: "c1", title: "Nobody tells you", score: 92, durationSec: 41, thumbnailUrl: null }] };
    const card = await show(run({ status: "done", result }), /Make clips/);
    expect(within(card).getByRole("link", { name: /Nobody tells you/ })).toHaveAttribute("href", "/dashboard/projects/p1?preview=c1");
    expect(within(card).getByRole("link", { name: "Review clips" })).toHaveAttribute("href", "/dashboard/projects/p1");
    expect(within(card).queryByText("Captions")).toBeNull();
  });

  it("say why a run failed", async () => {
    const card = await show(run({ status: "failed", items: [{ id: "v", label: "Ep. 42.mp4", state: "failed", note: "error", why: "The video has no speech we could find." }] }), /Make clips/);
    expect(within(card).getByText("The video has no speech we could find.")).toBeInTheDocument();
  });

  it("show posts at their local time, and Post as the button", async () => {
    const card = await show(action({ kind: "schedulePosts", title: "Post 1 video", danger: false, items: [{ id: "p0", label: "Funding truth", detail: "YouTube · My channel", facts: [{ key: "when", value: "2027-01-08T13:00:00.000Z" }, { key: "privacy", value: "unlisted" }, { key: "manual", value: "" }] }] }), /Post 1 video/);
    expect(within(card).getByText("When").nextSibling).toHaveTextContent("Fri, Jan 8");
    expect(within(card).getByText("Privacy").nextSibling).toHaveTextContent("Unlisted");
    expect(within(card).getByText(/You post this one yourself/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Post" })).toBeInTheDocument();
  });

  const tool = (over: object = {}) => action({ kind: "swapFace", title: "Swap a face", danger: false, href: "/dashboard/tools/face-swap", consent: true, items: [{ id: "a1", label: "team.png", cost: { credits: 2 }, facts: [{ key: "face", value: "me.png" }] }], ...over });

  it("ask for the consent tick before a face swap, and send it with the press", async () => {
    answer = () => Response.json({ action: tool({ status: "running", consent: undefined, progress: 5 }) });
    const card = await show(tool(), /Swap a face/);
    expect(within(card).getByText("Face from").nextSibling).toHaveTextContent("me.png");
    expect(within(card).getByText("Total: 2 AI credits")).toBeInTheDocument();
    const start = within(card).getByRole("button", { name: "Start" });
    expect(start).toBeDisabled();
    await userEvent.click(within(card).getByRole("checkbox", { name: /I own these photos/ }));
    await userEvent.click(start);
    expect(pressed[0]!.body).toEqual({ items: ["a1"], consent: true });
  });

  it("end with the file: shown, with Download and Open in editor; free tools say Free", async () => {
    const files = [{ assetId: "as1", name: "tiger.png", kind: "image", url: "https://cdn.test/tiger.png", download: "/api/media/download?src=x&name=tiger.png" }];
    const card = await show(tool({ kind: "makeImage", title: "Make an image", consent: undefined, status: "done", items: [{ id: "new", label: "A tiger", state: "done", cost: { credits: 2 } }], files }), /Make an image/);
    expect(within(card).getByRole("img", { name: "tiger.png" })).toHaveAttribute("src", "https://cdn.test/tiger.png");
    expect(within(card).getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/media/download?src=x&name=tiger.png");
    expect(within(card).getByRole("button", { name: "Open in editor" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Use in a post" })).toBeNull(); // only videos are posted
    const free = await show(tool({ kind: "compressVideo", title: "Compress a video", consent: undefined, items: [{ id: "v", label: "big.mp4", cost: { credits: 0 }, facts: [{ key: "quality", value: "low" }, { key: "freeTool", value: "" }] }] }), /Compress a video/);
    expect(within(free).getByText("Quality").nextSibling).toHaveTextContent("Low");
    expect(within(free).getByText("Free")).toBeInTheDocument();
  });

  it("name emails in their language, and follow a language change with the page", async () => {
    const lang = (over: object = {}) => action({ kind: "changeLanguage", title: "Change the language", danger: false, href: null, items: [{ id: "settings", label: "हिन्दी", state: "done", facts: [{ key: "language", value: "हिन्दी" }, { key: "emailOff", value: "newsletter" }] }], ...over });
    answer = () => Response.json({ action: lang({ status: "undone" }) });
    const card = await show(lang({ status: "done", undoable: true }), /Change the language/);
    expect(within(card).getByText("Turn off").nextSibling).toHaveTextContent("Newsletter");
    const plain = fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (url === "/api/auth/me" ? Response.json({ user: { preferredLanguage: "en" } }) : plain(url, init))));
    await userEvent.click(within(card).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(document.cookie).toContain("locale=en");
  });

  it("have no accessibility problems axe can find (PRD S9-6)", async () => {
    const axe = (await import("axe-core")).default;
    const files = [{ assetId: "as1", name: "trip.mp4", kind: "video", url: "https://cdn.test/trip.mp4", download: "/api/media/download?src=x&name=trip.mp4" }];
    history = {
      messages: [
        saved("m0", "user", "make it cinematic, caption it and export it"),
        saved("m1", "assistant", "Here's the plan: the look now, then **captions**, then the export.", [
          { type: "action", action: action({ id: "a1", kind: "editProject", title: "Change the edit", danger: false, status: "done", undoable: true, href: "/dashboard/editor?projectId=p1", items: [{ id: "p1", label: "Trip", state: "done", facts: [{ key: "filter", value: "Cinematic" }, { key: "fade", value: "1s" }, { key: "colour", value: "#000000" }] }] }) },
          { type: "action", action: action({ id: "a2", kind: "editorCaptions", title: "Caption the edit", danger: false, status: "pending", items: [{ id: "p1", label: "Trip", cost: { minutes: 2 } }] }) },
          { type: "action", action: action({ id: "a3", kind: "exportProject", title: "Export the video", danger: false, status: "running", progress: 40, items: [{ id: "p1", label: "Trip", state: "done" }] }) },
          { type: "action", action: action({ id: "a4", kind: "upscaleClip", title: "Upscale a clip", danger: false, status: "done", items: [{ id: "p1", label: "Clip 1 · Trip", state: "done" }], files }) },
          { type: "action", action: action({ id: "a5", kind: "deleteClips", status: "pending" }) },
        ]),
      ],
      remaining: 3,
      limit: 20,
    };
    const { container } = ui(<ChatView />);
    await screen.findByRole("region", { name: /Change the edit/ });
    await screen.findByRole("region", { name: /Delete 2 clips/ });
    // jsdom draws nothing, so colour contrast is checked by eye in the browser instead.
    const found = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });

  it("tell an open editor when the edit changed, or was put back, so it reloads", async () => {
    const edit = (over: object = {}) => action({ kind: "editProject", title: "Change the edit", danger: false, href: "/dashboard/editor?projectId=p%201", items: [{ id: "p 1", label: "Trip", state: "done", facts: [{ key: "filter", value: "Cinematic" }, { key: "loudness", value: "on" }] }], ...over });
    const heard: string[] = [];
    const listen = (e: Event) => heard.push((e as CustomEvent<{ projectId: string }>).detail.projectId);
    window.addEventListener("clipiro:project-changed", listen);
    try {
      answer = () => Response.json({ action: edit({ status: "undone" }) });
      const card = await show(edit({ status: "done", undoable: true }), /Change the edit/);
      expect(within(card).getByText("Even loudness").nextSibling).toHaveTextContent("On");
      expect(heard).toEqual([]); // it was already done when it was shown
      await userEvent.click(within(card).getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(heard).toEqual(["p 1"]));
    } finally {
      window.removeEventListener("clipiro:project-changed", listen);
    }
  });

  it("follow a job until it ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const running = (progress: number) => action({ kind: "x", title: "Start AutoClip", danger: false, status: "running", progress });
      answer = () => Response.json({ action: running(60) });
      const card = await show(running(10));
      expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "10");
      await vi.advanceTimersByTimeAsync(4100);
      await waitFor(() => expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60"));
      answer = () => Response.json({ action: action({ kind: "x", title: "Start AutoClip", danger: false, status: "done", items: [{ id: "v", label: "Ep. 42", state: "done" }] }) });
      await vi.advanceTimersByTimeAsync(4100);
      await waitFor(() => expect(within(card).getByText("Done")).toBeInTheDocument());
      const looks = pressed.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(pressed).toHaveLength(looks);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the ways in", () => {
  it("draw nothing while it's off for this person", () => {
    h.user = {};
    const Probe = () => <i>{useAssistant() === null ? "off" : "on"}</i>;
    const { container } = ui(<><AskAssistantButton /><AskAssistantBar /><ChatView /><Probe /></>);
    expect(container).toHaveTextContent(/^off$/);
    expect(calls).toEqual([]);
  });

  it("the button opens it over the page, knowing what's open until told otherwise", async () => {
    window.history.replaceState(null, "", "/dashboard/projects/p1?preview=c9");
    h.path = "/dashboard/projects/p1";
    const r = reply();
    post = () => new Response(r.body);
    ui(<AskAssistantButton />);
    await userEvent.click(screen.getByRole("button", { name: "Ask Clipiro AI" }));
    const dialog = await screen.findByRole("dialog", { name: "Clipiro AI" });
    expect(await within(dialog).findByText("About this clip")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole("textbox"), "caption this{Enter}");
    expect(sent[0]).toEqual({ text: "caption this", about: { kind: "clip", id: "c9" } });
    r.push({ type: "done", message: saved("m2", "assistant", "ok"), remaining: 1 });
    r.end();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Don’t use what’s open" }));
    await waitFor(() => expect(within(dialog).queryByText("About this clip")).toBeNull());
    await userEvent.type(within(dialog).getByRole("textbox"), "hi{Enter}");
    expect(sent[1]).toEqual({ text: "hi" });
  });

  it("the button isn't on the chat's own page", () => {
    h.path = "/dashboard/assistant";
    ui(<AskAssistantButton />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("the chat button pops the panel up over the page, and closes it again", async () => {
    localStorage.removeItem("clipiro-ai-privacy-seen");
    ui(<p>page</p>);
    const launcher = screen.getByRole("button", { name: "Open Clipiro AI" });
    expect(launcher).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(launcher);
    const panel = await screen.findByRole("dialog", { name: "Clipiro AI" });
    // Not a modal: the page underneath stays usable.
    expect(panel).toHaveAttribute("aria-modal", "false");
    expect(screen.getByText("page")).toBeVisible();
    expect(await within(panel).findByText("Hi! I'm Clipiro AI. What are we making today?")).toBeInTheDocument();
    expect(within(panel).getByText("Quick actions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close Clipiro AI", expanded: true })).toBeInTheDocument();

    // The note about where messages go, gone for good once closed.
    expect(within(panel).getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", "/privacy");
    await userEvent.click(within(panel).getByRole("button", { name: "Dismiss" }));
    expect(within(panel).queryByRole("link", { name: "privacy policy" })).toBeNull();
    expect(localStorage.getItem("clipiro-ai-privacy-seen")).toBe("1");

    await userEvent.click(within(panel).getAllByRole("button", { name: "Close Clipiro AI" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Open Clipiro AI" })).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Open Clipiro AI" }));
    await screen.findByRole("dialog", { name: "Clipiro AI" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("the chat button isn't on the chat's own page or in the editor", () => {
    for (const path of ["/dashboard/assistant", "/dashboard/editor"]) {
      h.path = path;
      const { unmount } = ui(<p>page</p>);
      expect(screen.queryByRole("button", { name: "Open Clipiro AI" })).toBeNull();
      unmount();
    }
  });

  it("Home's box asks straight away, and just opens it when empty", async () => {
    ui(<AskAssistantBar />);
    await userEvent.type(screen.getByRole("textbox", { name: "Ask Clipiro AI" }), "make shorts{Enter}");
    expect(await screen.findByRole("dialog", { name: "Clipiro AI" })).toBeInTheDocument();
    expect(sent).toEqual([{ text: "make shorts" }]);
  });

  it("shows the earlier conversation after a question asked before it had loaded", async () => {
    const r = reply();
    post = () => new Response(r.body);
    ui(<AskAssistantBar />);
    await userEvent.type(screen.getByRole("textbox", { name: "Ask Clipiro AI" }), "and now?{Enter}");
    const turn = [saved("m8", "user", "and now?"), saved("m9", "assistant", "Now this")];
    history = { messages: [saved("m1", "user", "an older question"), ...turn], remaining: 7, limit: 20 };
    r.push({ type: "user", message: turn[0]! });
    r.push({ type: "done", message: turn[1]!, remaining: 7 });
    r.end();
    expect(await screen.findByText("an older question")).toBeInTheDocument();
    expect(screen.getAllByText("and now?")).toHaveLength(1);
  });

  it("read the open item from the address", () => {
    expect(aboutFromUrl("/dashboard/projects/p1", "")).toEqual({ kind: "project", id: "p1" });
    expect(aboutFromUrl("/dashboard/projects/p1", "?clip=c1")).toEqual({ kind: "clip", id: "c1" });
    expect(aboutFromUrl("/dashboard/assets/a1", "")).toEqual({ kind: "asset", id: "a1" });
    expect(aboutFromUrl("/dashboard/editor", "?projectId=p9")).toEqual({ kind: "editor", id: "p9" });
    expect(aboutFromUrl("/dashboard/editor", "")).toBeUndefined();
    for (const path of ["/dashboard", "/dashboard/projects", "/dashboard/projects/collections/x", "/dashboard/assets"]) expect(aboutFromUrl(path, "")).toBeUndefined();
  });
});
