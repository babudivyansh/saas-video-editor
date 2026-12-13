import { router, type Href } from "expo-router";
import { useEffect, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BrandMark, Button, PhotoFade } from "@/components";
import { Enter, PhotoColumns, Press, useMotionOn } from "@/motion";
import { colors, derived, radius, type } from "@/theme";

// The four onboarding pages (design/screens/E-Welcome…E-Grow). The frame
// (OnboardingFrame, mounted once by the layout) holds what stays: the 500pt
// photo wall, which never stops moving, the logo and Skip. Each page brings
// its hero, step dots, headline, body and the lime CTA, and builds them as it
// opens (MOTION-002).
export const HERO_HEIGHT = 500;

/** How strongly the wall shows through on each page (the design dims it behind busier heroes). */
const WALL_OPACITY: Record<string, number> = { welcome: 0.75, generate: 0.2, create: 0.15, grow: 0.15 };

/** The logo's way in: from the middle of the screen, where the splash had it, up to its corner. */
function fromSplash() {
  "worklet";
  const move = { duration: 650, easing: Easing.out(Easing.cubic) };
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 260 }, { scale: 1.9 }] },
    animations: { opacity: withTiming(1, { duration: 300 }), transform: [{ translateY: withTiming(0, move) }, { scale: withTiming(1, move) }] },
  };
}

export function OnboardingFrame({ page, children }: { page: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const on = useMotionOn();
  const target = WALL_OPACITY[page] ?? 0.15;
  const opacity = useSharedValue(target);
  useEffect(() => {
    opacity.set(withTiming(target, { duration: on ? 700 : 0 }));
  }, [target, on, opacity]);
  const dim = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const height = HERO_HEIGHT + insets.top;
  return (
    <View style={styles.root}>
      <Animated.View style={[styles.wall, { height }, dim]}>
        <PhotoColumns height={height} tile={210} />
      </Animated.View>
      <PhotoFade height={height} />
      {children}
      <View style={[styles.top, { top: insets.top + 24, pointerEvents: "box-none" }]}>
        {/* Arrives from the middle of the splash, where it was the big card. */}
        <Animated.View entering={on ? fromSplash : undefined}>
          <BrandMark />
        </Animated.View>
        <Press onPress={() => router.replace("/login")} accessibilityRole="button" accessibilityLabel="Skip" accessibilityHint="Goes to log in" style={styles.skip}>
          <Text style={type(13, "medium")}>Skip</Text>
        </Press>
      </View>
    </View>
  );
}

export function OnboardingPage({
  step,
  title,
  body,
  cta,
  next,
  hero,
}: {
  step: number; // 0-based, of 4
  title: string;
  body: string;
  cta: string;
  next: Href;
  hero: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={{ minHeight: "100%", paddingBottom: insets.bottom + 32 }} bounces={false}>
        <View style={{ height: HERO_HEIGHT + insets.top }}>
          <View style={[StyleSheet.absoluteFill, { top: insets.top, pointerEvents: "box-none" }]}>
            {hero}
          </View>
        </View>

        <View style={styles.copy}>
          <View style={styles.dots} accessible accessibilityLabel={`Step ${step + 1} of 4`}>
            {[0, 1, 2, 3].map((i) => (
              <Dot key={i} state={i === step ? "on" : i === step - 1 ? "was" : "off"} />
            ))}
          </View>
          <Enter i={1}>
            <Text style={type(28, "bold", { tracking: -0.03, lineHeight: 1.12 })} textBreakStrategy="balanced" accessibilityRole="header">
              {title}
            </Text>
          </Enter>
          <Enter i={2}>
            <Text style={type(15, "regular", { color: colors.fgMuted, lineHeight: 1.55 })}>{body}</Text>
          </Enter>
          <View style={{ flexGrow: 1, minHeight: 24 }} />
          <Button label={cta} icon="arrowRight" fullWidth onPress={() => router.push(next)} />
        </View>
    </ScrollView>
  );
}

/** A step dot: the page's own stretches into a bar as the last one shrinks back. */
function Dot({ state }: { state: "on" | "was" | "off" }) {
  const on = useMotionOn();
  const w = useSharedValue(on ? (state === "was" ? 24 : 6) : state === "on" ? 24 : 6);
  useEffect(() => {
    if (on) w.set(withDelay(120, withSpring(state === "on" ? 24 : 6, { damping: 15, stiffness: 200 })));
  }, [on, state, w]);
  const wide = useAnimatedStyle(() => ({ width: w.value }));
  return <Animated.View style={[styles.dot, state === "on" && styles.dotOn, wide]} />;
}

/** The raised dark card used by the heroes (shadow from the designs). */
export const heroCard = {
  backgroundColor: colors.surface2,
  borderWidth: 1,
  borderColor: colors.lineStrong,
  boxShadow: `0 0 0 1px ${derived.hairline}, 0 8px 24px ${derived.shadow}`,
} as const;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  wall: { position: "absolute", left: 0, right: 0, top: 0 },
  top: { position: "absolute", left: 24, right: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between", zIndex: 2 },
  skip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    justifyContent: "center",
    backgroundColor: derived.glass,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  copy: { flexGrow: 1, paddingTop: 20, paddingHorizontal: 24, gap: 12 },
  dots: { flexDirection: "row", gap: 6, alignItems: "center" },
  dot: { height: 6, borderRadius: radius.pill, backgroundColor: colors.lineStrong },
  dotOn: { backgroundColor: colors.emeraldBright },
});
