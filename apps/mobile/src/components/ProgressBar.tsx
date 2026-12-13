import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useFill, useSweep } from "@/motion/pieces";
import { colors, radius } from "@/theme";

// 4–8px rounded bar on surface3. Emerald for progress; the designs use
// warning for drafts in progress and info for rendering.
export function ProgressBar({
  value,
  max = 100,
  height = 6,
  color = colors.emeraldBright,
  label,
  live = false,
}: {
  value: number;
  max?: number;
  height?: number;
  color?: string;
  label: string;
  /** Something is running right now: a light passes along the bar. */
  live?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  // The full-width fill slides in from the left: a transform, so no layout per frame.
  const filled = useFill(pct);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: `${filled.value - 100}%` }] }));
  const sweep = useSweep(live);
  return (
    <View
      style={[styles.track, { height }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
    >
      <Animated.View style={[styles.fill, { backgroundColor: color }, slide]}>
        {live ? <Animated.View style={[styles.light, sweep]} /> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: radius.pill, backgroundColor: colors.surface3, overflow: "hidden", alignSelf: "stretch" },
  light: { position: "absolute", top: 0, bottom: 0, left: 0, width: "30%", borderRadius: radius.pill, backgroundColor: colors.fg },
  fill: { overflow: "hidden", width: "100%", height: "100%", borderRadius: radius.pill },
});
