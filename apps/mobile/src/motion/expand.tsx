import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { BackHandler, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, interpolate, interpolateColor, makeMutable, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Header } from "@/components/Header";
import { StatusBarScrim } from "@/components/StatusBarScrim";
import { useScreenPadding } from "@/navigation/insets";
import { colors, radius } from "@/theme";
import { MS, useMotionOn } from "./config";
import { Press } from "./pieces";

// A card that grows into its detail page and shrinks back to where it was
// (MOTION-004). The card notes where it is on the window, the page opens
// over Home (a see-through route) and draws itself from that spot outwards.

type Rect = { x: number; y: number; w: number; h: number };
let from: Rect | null = null;
/** 0 = Home in front, 1 = a detail page is open over it (Home steps back a little). */
const depth = makeMutable(0);

/** Home's own part of it: goes on the view behind the page. */
export function useStepBack() {
  return useAnimatedStyle(() => ({ opacity: 1 - depth.value * 0.6, transform: [{ scale: 1 - depth.value * 0.05 }] }));
}

/** A card that opens `href` by growing into it. */
export function ExpandCard({ href, label, hint = "Opens the details", style, children }: { href: Href; label: string; hint?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const on = useMotionOn();
  const open = () => {
    const go = () => router.push(href);
    if (!on || !ref.current) return go();
    ref.current.measureInWindow((x, y, w, h) => {
      from = w > 0 ? { x, y, w, h } : null;
      go();
    });
  };
  return (
    <Press ref={ref} to={0.97} onPress={open} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} style={style}>
      {children}
    </Press>
  );
}

const OPEN = { duration: MS.open, easing: Easing.bezier(0.2, 0.85, 0.2, 1) };
const CLOSE = { duration: MS.close, easing: Easing.bezier(0.3, 0, 0.1, 1) };

/** The page a card grows into. Opened any other way (a link), it's simply there. */
export function ExpandPage({ title, onRefresh, children }: { title: string; onRefresh?: () => Promise<unknown>; children: ReactNode }) {
  const pad = useScreenPadding();
  const on = useMotionOn();
  const [card] = useState(() => {
    const r = on ? from : null;
    from = null;
    return r;
  });
  const root = useRef<ComponentRef<typeof View>>(null);
  const [page, setPage] = useState<{ w: number; h: number } | null>(null);
  const start = useSharedValue<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const size = useSharedValue({ w: 0, h: 0 });
  const p = useSharedValue(card ? 0 : 1);
  const closing = useRef(false);
  const [refreshing, setRefreshing] = useState(false);

  const measured = (w: number, h: number) => {
    if (page || !w) return;
    size.set({ w, h });
    setPage({ w, h });
    if (!card) return;
    // The card's place inside this page (on a tablet the app is a centred column).
    root.current?.measureInWindow((x, y) => {
      start.set({ x: card.x - x, y: card.y - y, w: card.w, h: card.h });
      p.set(withTiming(1, OPEN));
      depth.value = withTiming(1, OPEN);
    });
  };
  useEffect(() => () => void (depth.value = withTiming(0, { duration: 160 })), []);

  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/home")), []);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (!card) return leave();
    depth.value = withTiming(0, CLOSE);
    p.set(withTiming(0, CLOSE, () => {
      "worklet";
      scheduleOnRN(leave);
    }));
  }, [card, leave, p]);
  useFocusEffect(
    useCallback(() => {
      closing.current = false;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => (close(), true));
      return () => sub.remove();
    }, [close]),
  );

  const frame = useAnimatedStyle(() => {
    const t = p.value;
    const s = start.value;
    const at = (a: number, b: number) => a + (b - a) * t;
    if (!size.value.w) return { opacity: card ? 0 : 1, left: 0, top: 0, right: 0, bottom: 0 };
    return {
      // Melts into the card at its own size, so the card is never seen blank.
      opacity: interpolate(t, [0, 0.12], [0, 1], "clamp"),
      left: at(s.x, 0),
      top: at(s.y, 0),
      width: at(s.w, size.value.w),
      height: at(s.h, size.value.h),
      borderRadius: radius.card * (1 - t),
      borderWidth: t < 1 ? 1 : 0,
      backgroundColor: interpolateColor(t, [0, 1], [colors.surface2, colors.bg]),
    };
  });
  const body = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0.05, 0.45], [0, 1], "clamp") }));

  return (
    <View ref={root} style={styles.root} onLayout={(e) => measured(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}>
      <Animated.View style={[styles.frame, frame]}>
        <Animated.View style={[page ? { width: page.w, height: page.h } : styles.fill, body]}>
          <ScrollView
            contentContainerStyle={[styles.content, pad]}
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={async () => {
                    setRefreshing(true);
                    await onRefresh();
                    setRefreshing(false);
                  }}
                  tintColor={colors.emeraldBright}
                  colors={[colors.emeraldBright]}
                  progressBackgroundColor={colors.surface2}
                />
              ) : undefined
            }
          >
            <Header title={title} onBack={close} />
            {children}
          </ScrollView>
          <StatusBarScrim />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  frame: { position: "absolute", overflow: "hidden", backgroundColor: colors.bg, borderColor: colors.lineStrong },
  content: { paddingHorizontal: 16, gap: 14 },
});
