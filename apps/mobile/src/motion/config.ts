import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useIsFocused } from "expo-router";

// The app's motion, in one place (PRD §8.12, UI/UX plan §6; demo:
// design/motion/index.html). Everything runs on the UI thread and moves only
// position, size and opacity.

/** Off in tests (src/test/afterEnv.ts), where a number must be right at once and a loop never ends. */
export const motion = { enabled: true };

export const MS = { press: 120, enter: 450, stagger: 60, open: 430, close: 380, count: 900 } as const;
/** Later items than this arrive together: a long page shouldn't make anyone wait. */
export const MAX_STAGGER = 8;

/** False when Android's "Remove animations" is on. */
export function useMotionOn(): boolean {
  const reduced = useReducedMotion();
  return motion.enabled && !reduced;
}

/** True while the app is in front. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

/** Whether an endless animation should run: motion is on, this screen is showing and the app is in front. */
export function useLoopOn(): boolean {
  const on = useMotionOn();
  const focused = useIsFocused();
  const active = useAppActive();
  return on && focused && active;
}
