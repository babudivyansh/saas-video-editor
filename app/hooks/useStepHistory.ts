"use client";

// Browser Back/Forward for in-page steps.
//
// Tools keep their steps (pick a file → settings → result, AutoClip's
// 1 → 2 → 3, …) in React state, not in the URL. Without this hook the
// browser's Back button skips every step and leaves the tool, usually
// landing on the dashboard. With it, each step the user moves forward to
// gets its own history entry on the same URL, so Back walks back one step
// at a time and Forward walks forward again.
//
//   useStepHistory(step, (target) => { …move the UI to `target`… });
//
// `step` is the tool's current step as a number; higher is further in.
// The callback runs when Back/Forward lands on an entry for another step.
// Return `false` when the tool can't show that step (a job is still
// running, the result is gone): the hook then moves the browser off that
// entry, so the history and the page never disagree.
//
// Going back with the tool's own buttons ("Back", "Clear", "Start over")
// pops the matching entries too, so a later browser Back doesn't replay a
// step the user already left.
//
// Entries are pushed with the same URL through `window.history.pushState`,
// which Next.js patches to keep its router state on the entry.

import { useEffect, useRef } from "react";

const KEY = "__clipiroStep";

type StepState = { id: string; step: number };

function readStep(state: unknown, id: string): number | null {
  const s = (state as Record<string, unknown> | null)?.[KEY] as StepState | undefined;
  return s && s.id === id ? s.step : null;
}

export function useStepHistory(step: number, onStep: (target: number) => boolean | void): void {
  // Steps of the entries this hook pushed, bottom to top. The entry the
  // page loaded on is `baseStep` and is never popped by the hook.
  const stackRef = useRef<number[]>([]);
  const baseStepRef = useRef(step);
  const shownRef = useRef(step);
  // popstate events the hook caused itself and must not act on.
  const ignoreRef = useRef(0);
  const onStepRef = useRef(onStep);
  useEffect(() => { onStepRef.current = onStep; });

  // Entries are keyed by path. Coming back to the tool after leaving it
  // mid-flow restores its first step, so the entry the page loaded on is
  // re-marked as that step; older entries for steps that no longer exist
  // are skipped by the refusal path below.
  useEffect(() => {
    const id = window.location.pathname;
    if (readStep(window.history.state, id) != null) {
      const state = { ...(window.history.state ?? {}), [KEY]: { id, step: baseStepRef.current } };
      window.history.replaceState(state, "", window.location.href);
    }
  }, []);

  // Follow the tool's own step changes.
  useEffect(() => {
    const prev = shownRef.current;
    shownRef.current = step;
    if (step === prev) return;
    const stack = stackRef.current;
    const top = stack.length ? stack[stack.length - 1] : baseStepRef.current;
    if (step === top) return; // Back/Forward already put us here.

    if (step > top) {
      stack.push(step);
      const state = { ...(window.history.state ?? {}), [KEY]: { id: window.location.pathname, step } };
      window.history.pushState(state, "", window.location.href);
      return;
    }

    // Moved back in-page: drop the entries for steps we left.
    let pops = 0;
    while (stack.length && stack[stack.length - 1] > step) { stack.pop(); pops++; }
    if (pops > 0) {
      ignoreRef.current++;
      window.history.go(-pops);
    }
  }, [step]);

  useEffect(() => {
    function onPop(e: PopStateEvent) {
      if (ignoreRef.current > 0) { ignoreRef.current--; return; }
      const entryStep = readStep(e.state, window.location.pathname);
      const target = entryStep ?? baseStepRef.current;
      const current = shownRef.current;
      if (target === current) return;

      const stack = stackRef.current;
      const goingBack = target < current;
      if (onStepRef.current(target) !== false) {
        if (goingBack) {
          while (stack.length && stack[stack.length - 1] > target) stack.pop();
        } else if (entryStep != null && !stack.includes(entryStep)) {
          stack.push(entryStep);
        }
        shownRef.current = target;
        return;
      }
      // The tool can't show that step.
      if (goingBack) {
        // Back onto a step it can't leave for (a job is running): undo.
        ignoreRef.current++;
        window.history.go(1);
      } else {
        // Forward onto a step that's gone (the result was cleared), or Back
        // onto a stale entry from an earlier visit: step one entry back and
        // look again, so stale entries are skipped instead of dead clicks.
        window.history.go(-1);
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
}

/** The shape most single-page tools share: nothing picked (0) → input
 *  picked, settings showing (1) → a run started or finished (2).
 *
 *  Back from the result clears the result and keeps the input; Back from
 *  the input clears it. Back while a job is running is refused: the job
 *  keeps going and the tool's own Cancel stays the way to stop it. A
 *  cleared step can't be brought back, so Forward onto one is refused. */
export function useToolSteps(opts: {
  hasInput: boolean;
  hasResult: boolean;
  busy: boolean;
  clearInput: () => void;
  clearResult: () => void;
}): void {
  const step = !opts.hasInput ? 0 : opts.hasResult || opts.busy ? 2 : 1;
  useStepHistory(step, (target) => {
    if (opts.busy || target > step) return false;
    if (target <= 0) opts.clearInput();
    else opts.clearResult();
  });
}
