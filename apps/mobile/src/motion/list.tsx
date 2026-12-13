import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { StyleProp, View, ViewProps, ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useMotionOn } from "./config";
import { Enter, Pop } from "./pieces";

// Motion for FlashLists (MOTION-006). Cards deal in when the list first
// loads and never again: cells are recycled while scrolling, so anything that
// animated on mount would go off under the finger. When a few items are
// deleted or added, the rest slide to their new places.

type ListMotion = { dealing: boolean; moving: boolean };
const Ctx = createContext<ListMotion>({ dealing: false, moving: false });

const DEAL_MS = 900;
const MOVE_MS = 380;

/**
 * Were a few items taken out or put in, the rest staying? Another filter or
 * sort replaces or reorders the list, and the next page only adds to the end:
 * neither should send cards flying.
 */
export function isSmallChange(before: readonly string[], after: readonly string[]): boolean {
  if (!before.length || !after.length) return false;
  const was = new Set(before);
  const now = new Set(after);
  const kept = after.filter((id) => was.has(id));
  const removed = before.length - kept.length;
  const inFront = after.slice(0, after.lastIndexOf(kept[kept.length - 1] ?? "") + 1).filter((id) => !was.has(id)).length;
  if (removed + inFront === 0 || kept.length < before.length / 2) return false;
  // The ones that stayed are still in the same order.
  const order = before.filter((id) => now.has(id));
  return kept.every((id, i) => id === order[i]);
}

/** Wraps a FlashList. Give the list `CellRendererComponent={MovingCell}` and each card a `Deal`. */
export function ListMotionProvider({ ids, children }: { ids: readonly string[]; children: ReactNode }) {
  const on = useMotionOn();
  const key = ids.join(" ");
  const [seen, setSeen] = useState({ key, ids });
  const [moving, setMoving] = useState(false);
  const [dealing, setDealing] = useState(on);
  if (seen.key !== key) {
    setSeen({ key, ids });
    if (on && isSmallChange(seen.ids, ids)) setMoving(true);
  }
  const loaded = ids.length > 0;
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => setDealing(false), DEAL_MS);
    return () => clearTimeout(t);
  }, [loaded]);
  useEffect(() => {
    if (!moving) return;
    const t = setTimeout(() => setMoving(false), MOVE_MS + 120);
    return () => clearTimeout(t);
  }, [moving, key]);
  return <Ctx.Provider value={{ dealing, moving }}>{children}</Ctx.Provider>;
}

/** A card: rises in during the first load, pops in if it's added later by hand, otherwise is just there. */
export function Deal({ i, style, children }: { i: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { dealing, moving } = useContext(Ctx);
  const [how] = useState(() => (dealing ? "deal" : moving ? "pop" : null));
  if (how === "deal") return <Enter i={i} style={style}>{children}</Enter>;
  if (how === "pop") return <Pop style={style}>{children}</Pop>;
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** FlashList's cell: slides from where it was when the list closes a gap or makes room. */
export function MovingCell({ style, ref, ...rest }: ViewProps & { index?: number; ref?: Ref<View> }) {
  const { moving } = useContext(Ctx);
  const { left = 0, top = 0 } = (style ?? {}) as { left?: number; top?: number };
  const last = useRef({ left, top });
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { left, top };
    if (!moving || (was.left === left && was.top === top)) return;
    const slide = { duration: MOVE_MS, easing: Easing.out(Easing.cubic) };
    dx.set(was.left - left);
    dy.set(was.top - top);
    dx.set(withTiming(0, slide));
    dy.set(withTiming(0, slide));
  }, [moving, left, top, dx, dy]);
  const shift = useAnimatedStyle(() => ({ transform: [{ translateX: dx.value }, { translateY: dy.value }] }));
  return <Animated.View {...rest} ref={ref as never} style={[style, shift]} />;
}

/** The highlight behind a chosen tab or filter: glides from the last one to this one. Null until it knows where to be. */
export function useGlide(to: { x: number; w: number } | undefined) {
  const on = useMotionOn();
  const x = useSharedValue(0);
  const w = useSharedValue(0);
  const placed = useRef(false);
  const tx = to?.x;
  const tw = to?.w;
  useEffect(() => {
    if (tx == null || tw == null) return;
    const glide = on && placed.current;
    placed.current = true;
    const t = { duration: 240, easing: Easing.bezier(0.2, 0.85, 0.2, 1) };
    x.set(glide ? withTiming(tx, t) : tx);
    w.set(glide ? withTiming(tw, t) : tw);
  }, [tx, tw, on, x, w]);
  return useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], width: w.value }));
}
