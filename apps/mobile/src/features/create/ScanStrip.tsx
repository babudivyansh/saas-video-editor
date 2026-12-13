import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { sample, type SampleImage } from "@/lib/images";
import { useLoopOn } from "@/motion";
import { colors, radius } from "@/theme";

const FRAMES: readonly SampleImage[] = ["podcast-mic", "founder-portrait", "keynote-stage", "creator-smile", "clapper", "creator-golden"];

/** The video being read (MOTION-007): a light goes back and forth over a strip of frames. Decorative: sample photos, not the user's video. */
export function ScanStrip({ running }: { running: boolean }) {
  const on = useLoopOn() && running;
  const [w, setW] = useState(0);
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(0);
    if (on) p.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [on, p]);
  const beam = useAnimatedStyle(() => ({ transform: [{ translateX: p.value * Math.max(0, w - 3) }] }));
  return (
    <View style={styles.strip} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {FRAMES.map((f) => (
        <Image key={f} source={sample(f)} style={styles.frame} contentFit="cover" />
      ))}
      <View style={styles.dim} />
      {on ? (
        <Animated.View style={[styles.beam, beam]}>
          <View style={styles.glow} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { height: 84, flexDirection: "row", gap: 3, borderRadius: radius.tile, overflow: "hidden", backgroundColor: colors.surface3 },
  frame: { flex: 1, height: "100%" },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: colors.bg, opacity: 0.45 },
  beam: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.emeraldBright },
  glow: { position: "absolute", top: 0, bottom: 0, left: -24, width: 51, backgroundColor: colors.emeraldBright, opacity: 0.22 },
});
