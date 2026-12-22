// @vitest-environment jsdom
//
// Browser Back inside a tool must step back one screen at a time, not leave
// the tool (the bug: Back from any tool's second screen jumped to the
// dashboard, because the steps lived only in React state).
import { beforeEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { useStepHistory, useToolSteps } from "./useStepHistory";

function useFlow(canGo: (target: number) => boolean = () => true) {
  const [step, setStep] = useState(1);
  useStepHistory(step, (target) => {
    if (!canGo(target)) return false;
    setStep(target);
  });
  return { step, setStep };
}

const back = () => act(() => { window.history.back(); });
const forward = () => act(() => { window.history.forward(); });

beforeEach(() => {
  // Each test starts on a fresh entry of its own.
  window.history.pushState(null, "", "/dashboard/create/auto-clip");
});

describe("useStepHistory", () => {
  it("gives each step forward its own history entry, on the same URL", () => {
    const start = window.history.length;
    const { result } = renderHook(() => useFlow());
    act(() => result.current.setStep(2));
    act(() => result.current.setStep(3));
    expect(window.history.length).toBe(start + 2);
    expect(window.location.pathname).toBe("/dashboard/create/auto-clip");
  });

  it("walks Back one step at a time, then Forward again", async () => {
    const { result } = renderHook(() => useFlow());
    act(() => result.current.setStep(2));
    act(() => result.current.setStep(3));

    back();
    await waitFor(() => expect(result.current.step).toBe(2));
    back();
    await waitFor(() => expect(result.current.step).toBe(1));
    forward();
    await waitFor(() => expect(result.current.step).toBe(2));
  });

  it("drops the entries for steps left with the tool's own Back button", async () => {
    const { result } = renderHook(() => useFlow());
    const before = window.history.state;
    act(() => result.current.setStep(2));
    act(() => result.current.setStep(3));
    act(() => result.current.setStep(1));
    // Back on the base entry again, not stuck on a stale step-3 entry.
    await waitFor(() => expect(window.history.state).toEqual(before));
    expect(result.current.step).toBe(1);
  });

  it("refuses a Back the tool can't take, and puts the browser back", async () => {
    let allowed = false;
    const { result } = renderHook(() => useFlow(() => allowed));
    act(() => result.current.setStep(2));
    const onStep2 = window.history.state;

    back();
    await waitFor(() => expect(window.history.state).toEqual(onStep2));
    expect(result.current.step).toBe(2);

    allowed = true;
    back();
    await waitFor(() => expect(result.current.step).toBe(1));
  });
});

describe("useToolSteps", () => {
  it("Back clears the result first, then the file", async () => {
    const { result } = renderHook(() => {
      const [file, setFile] = useState(false);
      const [run, setRun] = useState(false);
      useToolSteps({ hasInput: file, hasResult: run, busy: false, clearInput: () => { setFile(false); setRun(false); }, clearResult: () => setRun(false) });
      return { file, run, setFile, setRun };
    });
    act(() => result.current.setFile(true));
    act(() => result.current.setRun(true));

    back();
    await waitFor(() => expect(result.current.run).toBe(false));
    expect(result.current.file).toBe(true);
    back();
    await waitFor(() => expect(result.current.file).toBe(false));
  });
});
