import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useGlide } from "@/motion/list";
import { colors, type } from "@/theme";

// Social Studio / Insights tabs: 4px-padded track (surface1, line border,
// radius 14) with equal 40-high segments; the selected one is surface3
// (design/screens/BN-Accounts.html).
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel: string;
}) {
  const [track, setTrack] = useState(0);
  // Equal segments, so the highlight's place follows from the track's width.
  const w = (track - 2 * (PAD + 1) - GAP * (options.length - 1)) / options.length;
  const glide = useGlide(track ? { x: Math.max(0, options.findIndex((o) => o.value === value)) * (w + GAP), w } : undefined);
  return (
    <View style={styles.track} onLayout={(e) => setTrack(e.nativeEvent.layout.width)} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {track ? <Animated.View style={[styles.glide, glide]} /> : null}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            aria-selected={selected}
            accessibilityLabel={o.label}
            hitSlop={{ top: 2, bottom: 2 }}
            style={[styles.segment, selected && !track && styles.selected]}
          >
            <Text style={[type(13, selected ? "semibold" : "medium", { color: selected ? colors.fg : colors.fgMuted }), { textAlign: "center" }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const PAD = 4;
const GAP = 6;

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    gap: GAP,
    padding: PAD,
    borderRadius: 14,
    backgroundColor: colors.surface1,
    borderWidth: 1,
    borderColor: colors.line,
  },
  segment: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  glide: { position: "absolute", left: PAD, top: PAD, bottom: PAD, borderRadius: 10, backgroundColor: colors.surface3 },
  selected: { backgroundColor: colors.surface3 },
});
