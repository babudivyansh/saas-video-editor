import { useState } from "react";
import { ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import Animated from "react-native-reanimated";
import { colors, radius, type } from "@/theme";
import { useGlide } from "@/motion/list";
import { Press } from "@/motion/pieces";
import { hitSlopFor } from "./touch";

export type ChipProps = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  /** Leading count, e.g. "Scheduled 3". */
  count?: number;
  testID?: string;
  /** The row draws the highlight behind it (FilterPills). */
  bare?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
};

// Filter pill: 36 high (hitSlop to 44), selected = solid fg with bg text
// (design/screens/BN-Projects.html, BN-Assets.html).
export function Chip({ label, selected = false, onPress, count, testID, bare = false, onLayout }: ChipProps) {
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      aria-selected={selected}
      accessibilityLabel={count != null ? `${label}, ${count}` : label}
      hitSlop={hitSlopFor(80, 36)}
      testID={testID}
      onLayout={onLayout}
      style={[styles.chip, selected ? (bare ? styles.bare : styles.on) : styles.off]}
    >
      <Text style={type(13, selected ? "semibold" : "medium", { color: selected ? colors.bg : colors.fgMuted })} numberOfLines={1}>
        {label}
        {count != null ? ` ${count}` : ""}
      </Text>
    </Press>
  );
}

export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel: string;
}) {
  const [at, setAt] = useState<Record<string, { x: number; w: number }>>({});
  const here = at[value];
  const glide = useGlide(here);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={styles.row}
    >
      {here ? <Animated.View style={[styles.glide, glide]} /> : null}
      {options.map((o) => (
        <Chip
          key={o.value}
          label={o.label}
          count={o.count}
          selected={o.value === value}
          bare={!!here}
          onLayout={({ nativeEvent: { layout } }) => setAt((l) => (l[o.value]?.x === layout.x && l[o.value]?.w === layout.width ? l : { ...l, [o.value]: { x: layout.x, w: layout.width } }))}
          onPress={() => onChange(o.value)}
          testID={`filter-${o.value}`}
        />
      ))}
      <View style={{ width: 4 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, justifyContent: "center" },
  on: { backgroundColor: colors.fg, borderColor: colors.fg },
  bare: { borderColor: "transparent" },
  // Behind the chips, between the row's paddings.
  glide: { position: "absolute", left: 0, top: 4, bottom: 4, borderRadius: radius.pill, backgroundColor: colors.fg },
  off: { backgroundColor: "transparent", borderColor: colors.lineStrong },
  row: { gap: 8, paddingVertical: 4 },
});
