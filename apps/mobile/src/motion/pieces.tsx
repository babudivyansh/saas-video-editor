import { createContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { Pressable, type PressableProps, type StyleProp, type View, type ViewProps, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { MAX_STAGGER, MS, useLoopOn, useMotionOn } from "./config";

const wait = (i: number) => Math.min(i, MAX_STAGGER) * MS.stagger;

// Entrances are animated styles, not Reanimated's `entering`: a card whose
// number is counting lays out again on every frame, and an `entering` started
// in the middle of that can be lost, leaving the view invisible.

/** 0 → 1 once, when the component first appears. */
function useArrival(to: (on: 1) => number, delay: number) {
  const on = useMotionOn();
  const v = useSharedValue(on ? 0 : 1);
  const [start] = useState(() => ({ to, delay }));
  useEffect(() => {
    v.set(on ? withDelay(start.delay, start.to(1)) : 1);
  }, [on, start, v]);
  return v;
}

const rise = (to: number) => withTiming(to, { duration: MS.enter, easing: Easing.out(Easing.cubic) });
const spring = (to: number) => withSpring(to, { damping: 13, stiffness: 170, mass: 0.7 });

/** True inside something that's already arriving, so its parts don't arrive twice. */
export const Inside = createContext(false);

/** Rises into place as it first appears; `i` is its turn. */
export function Enter({ i = 0, style, children, ...rest }: Omit<ViewProps, "style"> & { i?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const p = useArrival(rise, wait(i));
  const arriving = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 22 * (1 - p.value) }] }));
  return (
    <Inside value={true}>
      <Animated.View {...rest} style={[style, arriving]}>
        {children}
      </Animated.View>
    </Inside>
  );
}

/** Pops into place with a little overshoot: scores, badges, small cards. */
export function Pop({ i = 0, style, children, ...a11y }: { i?: number; style?: StyleProp<ViewStyle>; children: ReactNode; accessible?: boolean; accessibilityLabel?: string }) {
  const p = useArrival(spring, wait(i) * 1.6);
  const arriving = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value * 2), transform: [{ scale: 0.6 + 0.4 * p.value }] }));
  return (
    <Animated.View {...a11y} style={[style, arriving]}>
      {children}
    </Animated.View>
  );
}

/** Drifts gently up and down for as long as the screen shows. */
export function Float({ i = 0, by = 10, style, children }: { i?: number; by?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const on = useLoopOn();
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(on ? withDelay(i * 350, withRepeat(withTiming(-by, { duration: 1700, easing: Easing.inOut(Easing.sin) }), -1, true)) : withTiming(0, { duration: 200 }));
  }, [on, i, by, y]);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[style, moving]}>{children}</Animated.View>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
type State = { pressed: boolean };

/**
 * A Pressable that dips under the finger. Same props; `style` may be a
 * function of `pressed`, as with Pressable.
 */
export function Press({ style, onPressIn, onPressOut, to = 0.96, ref, ...rest }: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle> | ((s: State) => StyleProp<ViewStyle>); /** How far it shrinks. */ to?: number; ref?: Ref<ComponentRef<typeof View>> }) {
  const on = useMotionOn();
  const [pressed, setPressed] = useState(false);
  const scale = useSharedValue(1);
  const dip = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      ref={ref}
      onPressIn={(e) => {
        setPressed(true);
        if (on) scale.set(withTiming(to, { duration: MS.press }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        scale.set(withSpring(1, { damping: 14, stiffness: 260 }));
        onPressOut?.(e);
      }}
      style={[typeof style === "function" ? style({ pressed }) : style, dip]}
    />
  );
}

/** A number on its way to `value`: from 0 the first time, then from what it was. */
export function useCountUp(value: number, delay = 0): number {
  const on = useMotionOn();
  const [shown, setShown] = useState(on ? 0 : value);
  const from = useRef(on ? 0 : value);
  useEffect(() => {
    if (!on || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = Date.now() + delay;
    const was = from.current;
    let frame = 0;
    const step = () => {
      const p = Math.min(1, Math.max(0, (Date.now() - start) / MS.count));
      const now = Math.round(was + (value - was) * (1 - (1 - p) ** 3));
      from.current = now;
      setShown(now);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, on, delay]);
  return shown;
}

/** 0 → 1 once, after `delay`: for bars and rings to fill with. At 1 from the start with motion off. */
export function useFill(to: number, delay = 120) {
  const on = useMotionOn();
  const v = useSharedValue(on ? 0 : to);
  useEffect(() => {
    v.set(on ? withDelay(delay, withTiming(to, { duration: MS.count, easing: Easing.out(Easing.cubic) })) : to);
  }, [to, on, delay, v]);
  return v;
}

/** Lights its words up one after another, round and round (burned-in captions). 0…count, stepping. */
export function useWordBeat(count: number, beatMs = 420): number {
  const on = useLoopOn();
  const [beat, setBeat] = useState(count - 1);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setBeat((b) => (b + 1) % count), beatMs);
    return () => clearInterval(t);
  }, [on, count, beatMs]);
  return beat;
}

/**
 * Breathes slowly a few times, then rests: the Create button. Never endless:
 * it's on every tab screen, and one thing that always moves keeps the phone
 * drawing 120 frames a second (a whole CPU core, measured 2026-12-14).
 */
export function usePulse(on: boolean, by = 0.06) {
  const s = useSharedValue(1);
  useEffect(() => {
    s.set(on ? withRepeat(withSequence(withTiming(1 + by, { duration: 1400, easing: Easing.inOut(Easing.sin) }), withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) })), 3) : withTiming(1));
  }, [on, by, s]);
  return useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
}

/** A light passing from left to right over its parent (the light is 30% as wide), again and again. */
export function useSweep(running: boolean) {
  const on = useLoopOn() && running;
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(0);
    if (on) p.set(withRepeat(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.quad) }), -1));
  }, [on, p]);
  return useAnimatedStyle(() => ({ opacity: on ? 0.35 * Math.sin(Math.PI * p.value) : 0, transform: [{ translateX: `${-100 + p.value * 434}%` }] }));
}
