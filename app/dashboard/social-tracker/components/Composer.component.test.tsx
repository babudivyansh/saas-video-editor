// @vitest-environment jsdom
//
// The composer promises what will happen to a post: Clipiro sends it, or the
// person does. That depends on `autoPost` from the server (Instagram and
// Facebook join YouTube once META_PUBLISH_ENABLED is on), not on the platform.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "@/app/components/ui/Toast";
import { Composer } from "./Composer";

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), back: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k }));
const api = vi.hoisted(() => vi.fn());
vi.mock("./useSocialApi", async (orig) => ({ ...(await orig<typeof import("./useSocialApi")>()), useSocialApi: () => api }));

const VIDEO = { kind: "clip" as const, id: "c1", title: "My clip", subtitle: "Talk", durationSec: 20, thumbnailUrl: null };
const yt = { id: "yt", provider: "youtube", label: "chan", active: true, autoPost: true };
const ig = (autoPost?: boolean, id = "ig") => ({ id, provider: "instagram", label: id, active: true, autoPost });

function show(accounts: Array<{ id: string; provider: string; label: string; active: boolean; autoPost?: boolean }>) {
  render(
    <ToastProvider>
      <Composer
        videos={[VIDEO]}
        initialVideo={VIDEO}
        accounts={accounts}
        initialAccountIds={accounts.map((a) => a.id)}
        bestSlots={[]}
        captionCost={0}
      />
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.mockResolvedValue({ posts: [], warnings: [] });
});

describe("Composer: who posts it", () => {
  it("Meta posting off: Instagram is the person's to post and lands in Needs you", async () => {
    show([ig(false)]);
    expect(screen.getByText(/Instagram: you post it yourself/)).toBeInTheDocument();
    expect(screen.getByText("Added to Posts for you to post.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add to Posts" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dashboard/social-tracker/posts?filter=needs-you"));
  });

  it("Meta posting on: Instagram is posted now, with no YouTube title field", async () => {
    show([ig(true)]);
    expect(screen.queryByText(/you post it yourself/)).not.toBeInTheDocument();
    expect(screen.getByText("Posts to Instagram now.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/YouTube title/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Post now" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dashboard/social-tracker/posts?filter=scheduled"));
  });

  it("keeps Meta's caption limit when Clipiro posts it", () => {
    show([yt, ig(true)]);
    expect(screen.getByText("0 / 2,200")).toBeInTheDocument();
    expect(screen.getByLabelText(/YouTube title/)).toBeInTheDocument();
  });

  it("names a platform once, however many of its accounts are picked", () => {
    show([yt, ig(true, "ig1"), ig(true, "ig2")]);
    expect(screen.getByText("Posts to YouTube and Instagram now.")).toBeInTheDocument();
  });

  it("without autoPost, only YouTube counts as automatic", () => {
    show([{ ...yt, autoPost: undefined }, ig(undefined)]);
    expect(screen.getByText("Posts to YouTube now.")).toBeInTheDocument();
    expect(screen.getByText(/Instagram: you post it yourself/)).toBeInTheDocument();
  });
});
