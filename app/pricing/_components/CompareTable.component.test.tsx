// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const launch = vi.hoisted(() => ({ VIDEO_STUDIO_LIVE: false }));
vi.mock("@/lib/video-studio/launch", () => launch);
import { CompareTable } from "./CompareTable";

afterEach(cleanup);
const open = () => { render(<CompareTable subs={[]} term={1} />); fireEvent.click(screen.getByRole("button")); };
const cells = (label: string) => [...screen.getByText(label).closest("tr")!.querySelectorAll("td")].map((c) => c.textContent?.trim() || c.querySelector("[aria-label]")?.getAttribute("aria-label"));

describe("pricing comparison", () => {
  it("says nothing of Video Studio before its launch", () => {
    launch.VIDEO_STUDIO_LIVE = false;
    open();
    expect(screen.queryByText("Video Studio models")).toBeNull();
  });
  it("shows what each plan can make after it", () => {
    launch.VIDEO_STUDIO_LIVE = true;
    open();
    const free = cells("30 and 45-second AI videos")[0];
    const paid = cells("30 and 45-second AI videos")[1];
    expect(free).not.toBe(paid);
    expect(cells("News videos (Hindi and English)")).toEqual([free, paid, paid, paid]);
    expect(cells("One continuous 45-second shot")).toEqual([free, free, paid, paid]);
    expect(cells("Video Studio models")).toHaveLength(4);
  });
});
