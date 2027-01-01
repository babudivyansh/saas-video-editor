// @vitest-environment jsdom
//
// Home's launch box on a phone: Upload leads, a demo is offered to someone with
// no projects yet, the link is second, and a refused video is reported.
// (jsdom has no Tailwind, so what `sm:hidden` hides is checked in e2e.)

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/en.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/components/AuthContext", () => ({ useAuth: () => ({ user: { tier: "free", intendedUse: null }, token: "t" }) }));
vi.mock("@/app/components/assets/AssetPicker", () => ({ AssetPicker: () => null }));
vi.mock("@/app/dashboard/assets/hooks/useUploadQueue", () => ({
  useUploadQueue: () => ({ items: [], addFiles: vi.fn(), cancel: vi.fn(), dismiss: vi.fn(), retry: vi.fn() }),
}));
vi.mock("@/app/components/billing/BillingOverlayContext", () => ({ useOpenPlans: () => vi.fn(), useOpenOffer: () => vi.fn() }));
vi.mock("@/app/components/billing/CreditModalContext", () => ({ useInsufficientCredits: () => ({ open: vi.fn() }) }));
vi.mock("@/app/hooks/useVideoGenerate", () => ({
  getStoredToken: () => "t",
  useVideoGenerate: () => ({ generateAutoClipForProject: vi.fn(), paymentBlock: null, clearPaymentBlock: vi.fn() }),
}));
const trackEvent = vi.fn();
vi.mock("@/app/hooks/useOnboarding", () => ({ useOnboarding: () => ({ trackEvent }) }));
const demos = [{ slug: "podcast" }];
vi.mock("./DemoProjects", () => ({ useDemoProjects: () => demos, demoHref: (s: string) => `/dashboard/demo/${s}` }));
const trackRefusal = vi.fn();
vi.mock("@/app/components/billing/trackFunnel", () => ({ trackRefusal, trackFunnel: vi.fn(), useTrackShown: vi.fn() }));

const { AutoClipLaunchBox, focusLaunchBox } = await import("./AutoClipLaunchBox");
const show = (offerDemo = false) =>
  render(<NextIntlClientProvider locale="en" messages={messages}><AutoClipLaunchBox offerDemo={offerDemo} /></NextIntlClientProvider>);
const PHONE_UPLOAD = { name: "Upload a video from your phone" };

beforeEach(() => vi.clearAllMocks());

describe("AutoClipLaunchBox on a phone", () => {
  it("leads with Upload, says the 15-second minimum up front, and opens the picker", () => {
    const { container } = show();
    const open = vi.spyOn(container.querySelector<HTMLInputElement>("input[type=file]")!, "click");
    expect(screen.getByText(/15 seconds or longer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", PHONE_UPLOAD));
    expect(open).toHaveBeenCalledOnce();
    expect(trackEvent).toHaveBeenCalledWith("launch_upload_tapped");
  });

  it("offers a demo only to someone with no projects", () => {
    const { unmount } = show(true);
    expect(screen.getByRole("link", { name: "Try a demo first" })).toHaveAttribute("href", "/dashboard/demo/podcast");
    unmount();
    show(false);
    expect(screen.queryByRole("link", { name: "Try a demo first" })).toBeNull();
  });

  it("brings Get clips back once a link is typed", () => {
    show();
    const get = screen.getByRole("button", { name: "Get clips in 1 click" });
    expect(get).toHaveClass("max-sm:hidden");
    fireEvent.change(screen.getByRole("textbox", { name: "Video link" }), { target: { value: "https://youtu.be/x" } });
    expect(get).not.toHaveClass("max-sm:hidden");
  });

  it("reports a refused file", async () => {
    const { container } = show();
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "notes.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't a supported video/);
    await waitFor(() => expect(trackRefusal).toHaveBeenCalledWith("home", "type"));
  });

  it("focuses Upload while it is on screen, and the link when it is not", () => {
    show();
    focusLaunchBox();
    expect(screen.getByRole("button", PHONE_UPLOAD)).toHaveFocus();
    screen.getByRole("button", PHONE_UPLOAD).parentElement!.style.display = "none";
    focusLaunchBox();
    expect(screen.getByRole("textbox", { name: "Video link" })).toHaveFocus();
  });
});
