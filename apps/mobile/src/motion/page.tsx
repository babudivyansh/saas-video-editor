import { Image, type ImageSource } from "expo-image";
import { useEffect, useState, useContext, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from "react-native-reanimated";
import { MS, useLoopOn, useMotionOn } from "./config";
import { Enter, Inside, useCountUp, useFill } from "./pieces";

// Motion for whole pages (MOTION-009, MOTION-010): blocks arrive one after
// another without each page numbering them.

let turn = 0;
let lastAt = 0;
/** 0, 1, 2… for blocks that appear together; starts over for the next batch. */
function nextTurn(): number {
  const now = performance.now();
  turn = now - lastAt > 120 ? 0 : turn + 1;
  lastAt = now;
  return turn;
}

/** A View that rises into place when it first appears. Inside another one (or a sheet, or a list's card) it's a plain View: the outer one brings it along. */
export function Arrive({ style, children, ...rest }: ViewProps & { children?: ReactNode }) {
  const inside = useContext(Inside);
  const [i] = useState(() => (inside ? 0 : nextTurn()));
  if (inside)
    return (
      <View {...rest} style={style}>
        {children}
      </View>
    );
  return (
    <Enter i={i} style={style as StyleProp<ViewStyle>} {...rest}>
      {children}
    </Enter>
  );
}

/** "12.4k", "5.2%", "1,171 h" as a number to count and the rest to leave alone. Null when there's no number to count. */
export function splitFigure(value: string): { n: number; decimals: number; write: (n: number) => string } | null {
  const m = /^(\D*?)(\d[\d,]*)(?:\.(\d+))?(.*)$/.exec(value);
  // A second number means it isn't one figure ("Tue 6 PM – 9 PM", "1:30").
  if (!m || /\d/.test(m[4]!) || m[4]!.startsWith(":")) return null;
  const decimals = m[3]?.length ?? 0;
  const commas = m[2]!.includes(",");
  const n = Number(m[2]!.replace(/,/g, "") + (m[3] ? `.${m[3]}` : ""));
  const write = (x: number) => `${m[1]}${commas ? x.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : x.toFixed(decimals)}${m[4]}`;
  return { n, decimals, write };
}

/** A written-out figure that counts up to itself. Text only: goes inside a <Text>. */
export function CountText({ value }: { value: string }) {
  const f = splitFigure(value);
  const scale = 10 ** (f?.decimals ?? 0);
  const shown = useCountUp(f ? Math.round(f.n * scale) : 0, 150);
  if (!f || shown === Math.round(f.n * scale)) return <>{value}</>;
  return <>{f.write(shown / scale)}</>;
}

/**
 * Uncovers its content from one edge: a finished image from the top, a chart
 * from the left. Two opposite slides, so nothing is laid out per frame.
 */
export function Wipe({ from, size, i = 0, ready = true, style, children }: { from: "left" | "top"; /** Its width (left) or height (top), in dp. */ size: number; i?: number; /** Stays covered until this is true. */ ready?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const on = useMotionOn();
  const p = useFill(ready || !on ? 1 : 0, 120 + i * MS.stagger * 2);
  const out = useAnimatedStyle(() => ({ transform: from === "left" ? [{ translateX: -size * (1 - p.value) }] : [{ translateY: -size * (1 - p.value) }] }));
  const back = useAnimatedStyle(() => ({ transform: from === "left" ? [{ translateX: size * (1 - p.value) }] : [{ translateY: size * (1 - p.value) }] }));
  const box = from === "left" ? { width: size } : { height: size };
  return (
    <View style={[{ overflow: "hidden" }, style]}>
      <Animated.View style={[{ overflow: "hidden" }, box, out]}>
        <Animated.View style={[box, back]}>{children}</Animated.View>
      </Animated.View>
    </View>
  );
}

/** A finished picture, uncovered from the top once it has downloaded (not before: the cover would lift on nothing). */
export function WipeImage({ source, height, i }: { source: ImageSource | number | string | null | undefined; height: number; i?: number }) {
  const [ready, setReady] = useState(false);
  return (
    <Wipe from="top" size={height} i={i} ready={ready} style={StyleSheet.absoluteFill}>
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" onLoad={() => setReady(true)} />
    </Wipe>
  );
}

/** Comes in from the side it was asked from: the next month from the right, the last from the left. */
export function SlideIn({ from, style, children }: { from: -1 | 0 | 1; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const on = useMotionOn();
  const p = useSharedValue(on && from ? 0 : 1);
  useEffect(() => {
    p.set(withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) }));
  }, [p]);
  const move = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateX: 40 * from * (1 - p.value) }] }));
  return <Animated.View style={[style, move]}>{children}</Animated.View>;
}

/** Bars of a sound wave. They dance while it plays and rest at their own heights otherwise. Decorative. */
export function Wave({ bars, playing, style, barStyle }: { bars: readonly number[]; playing: boolean; style: StyleProp<ViewStyle>; barStyle: StyleProp<ViewStyle> }) {
  const on = useLoopOn() && playing;
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(0);
    if (on) t.set(withRepeat(withTiming(1, { duration: 1100, easing: Easing.linear }), -1));
  }, [on, t]);
  return (
    <View style={style} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bars.map((h, i) => (on ? <Dancing key={i} i={i} h={h} t={t} style={barStyle} /> : <View key={i} style={[barStyle, { height: `${h}%` }]} />))}
    </View>
  );
}

function Dancing({ i, h, t, style }: { i: number; h: number; t: { value: number }; style: StyleProp<ViewStyle> }) {
  const move = useAnimatedStyle(() => ({ transform: [{ scaleY: 0.65 + 0.35 * Math.sin(2 * Math.PI * t.value + i * 1.7) }] }));
  return <Animated.View style={[style, { height: `${h}%` }, move]} />;
}

/** Three dots taking turns: a reply on its way. */
export function Dots({ colors, style, dotStyle }: { colors: readonly string[]; style: StyleProp<ViewStyle>; dotStyle: StyleProp<ViewStyle> }) {
  return (
    <View style={style}>
      {colors.map((c, i) => (
        <Dot key={c} i={i} style={[dotStyle, { backgroundColor: c }]} />
      ))}
    </View>
  );
}

function Dot({ i, style }: { i: number; style: StyleProp<ViewStyle> }) {
  const on = useLoopOn();
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(on ? withDelay(i * 140, withRepeat(withTiming(-6, { duration: 380, easing: Easing.inOut(Easing.quad) }), -1, true)) : 0);
  }, [on, i, y]);
  const hop = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[style, hop]} />;
}
