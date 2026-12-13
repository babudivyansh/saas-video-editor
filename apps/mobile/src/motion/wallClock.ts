import { cancelAnimation, Easing, makeMutable, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";

// How far each photo column has travelled, 0 → 1 of one set of photos, for
// ever. Shared by every wall on the same clock, so the wall on the next
// onboarding page picks up exactly where the last one was.

export type WallClock = { columns: SharedValue<number>[]; /** Keeps it running; returns the release. */ hold: () => () => void };

function createClock(seconds: readonly number[]): WallClock {
  const columns = seconds.map(() => makeMutable(0));
  let holders = 0;
  const run = () =>
    columns.forEach((v, i) => {
      const lap = seconds[i]! * 1000;
      // Finish the lap it was stopped in, then go round and round.
      v.value = withTiming(1, { duration: lap * (1 - v.value), easing: Easing.linear }, (done) => {
        "worklet";
        if (!done) return;
        v.value = 0;
        v.value = withRepeat(withTiming(1, { duration: lap, easing: Easing.linear }), -1, false);
      });
    });
  return {
    columns,
    hold: () => {
      if (++holders === 1) run();
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        if (--holders === 0) columns.forEach((v) => cancelAnimation(v));
      };
    },
  };
}

/** Splash, onboarding and sign-in. */
export const introClock = createClock([34, 42, 38]);
/** Home's AutoClip card: smaller photos, a little quicker. */
export const homeClock = createClock([22, 28, 25]);
