import { Image } from "expo-image";
import { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { sample, type SampleImage } from "@/lib/images";
import { useLoopOn } from "./config";
import { introClock, type WallClock } from "./wallClock";

const COLUMNS: readonly (readonly SampleImage[])[] = [
  ["creator-violet", "gym-lift", "creator-smile", "dj-neon"],
  ["creator-golden", "travel-summit", "creator-hat", "creator-denim"],
  ["founder-portrait", "clapper", "podcast-mic", "keynote-stage"],
];

/** How many times a column repeats its photos so it never runs out while it moves by one set. */
export const copiesFor = (height: number, set: number) => Math.ceil(height / set) + 1;

/**
 * Three columns of clips that never stop (MOTION-001): the first climbs, the
 * second falls, the third climbs. Each column moves by exactly one set of
 * photos and starts again, so the loop has no seam. Decorative.
 */
export function PhotoColumns({ height, tile, gap = 8, rounded = 14, clock = introClock, paused = false, style }: { height: number; tile: number; gap?: number; rounded?: number; clock?: WallClock; /** Out of sight (scrolled past): hold still. */ paused?: boolean; style?: StyleProp<ViewStyle> }) {
  const on = useLoopOn() && !paused;
  useEffect(() => (on ? clock.hold() : undefined), [on, clock]);
  return (
    <View style={[styles.wall, { height, gap, paddingHorizontal: gap }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {COLUMNS.map((photos, c) => (
        <Column key={c} photos={photos} travelled={clock.columns[c]!} down={c === 1} height={height} tile={tile} gap={gap} rounded={rounded} />
      ))}
    </View>
  );
}

function Column({ photos, travelled, down, height, tile, gap, rounded }: { photos: readonly SampleImage[]; travelled: SharedValue<number>; down: boolean; height: number; tile: number; gap: number; rounded: number }) {
  const set = photos.length * (tile + gap);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: -set * (down ? 1 - travelled.value : travelled.value) }] }));
  return (
    <Animated.View style={[styles.col, { gap }, moving]}>
      {Array.from({ length: copiesFor(height, set) }, (_, n) =>
        photos.map((p) => <Image key={`${n}-${p}`} source={sample(p)} style={{ width: "100%", height: tile, borderRadius: rounded }} contentFit="cover" cachePolicy="memory-disk" />),
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wall: { flexDirection: "row", overflow: "hidden" },
  col: { flex: 1 },
});
