import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Press } from "@/motion/pieces";
import { colors, derived, type } from "@/theme";
import { Icon } from "./Icon";

// 22px box, radius 6; checked = emerald fill with dark tick
// (design/screens/E-Signup.html terms checkbox).
//
// A plain-text label: the whole row is the target. A rich label (one that can
// hold links, like the sign-up terms): the BOX is the checkbox, with a 44pt hit
// area, and the label sits beside it. Grouping a rich label into the checkbox
// hid its links from TalkBack, and a tap on the row's middle opened a link
// instead of ticking the box (Sprint 1 Maestro run on a real phone).
export function Checkbox({
  checked,
  onChange,
  label,
  accessibilityLabel,
  disabled,
  testID,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: ReactNode;
  /** Needed when `label` is not plain text. */
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
}) {
  if (typeof label !== "string") {
    return (
      <View style={[styles.row, disabled && { opacity: 0.4 }]}>
        <Press
          onPress={() => onChange(!checked)}
          disabled={disabled}
          accessibilityRole="checkbox"
          aria-checked={checked}
          aria-disabled={!!disabled}
          accessibilityLabel={accessibilityLabel}
          hitSlop={11}
          testID={testID}
          style={[styles.box, checked ? styles.on : styles.off]}
        >
          {checked && <Icon name="check" size={14} color={colors.bg} strokeWidth={3} />}
        </Press>
        <View style={styles.label}>{label}</View>
      </View>
    );
  }
  return (
    <Press
      onPress={() => onChange(!checked)}
      disabled={disabled}
      accessibilityRole="checkbox"
      aria-checked={checked}
      aria-disabled={!!disabled}
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      style={[styles.row, disabled && { opacity: 0.4 }]}
    >
      <View style={[styles.box, checked ? styles.on : styles.off]}>
        {checked && <Icon name="check" size={14} color={colors.bg} strokeWidth={3} />}
      </View>
      <Text style={[type(14, "regular", { color: colors.fgMuted }), styles.label]}>{label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 44, paddingVertical: 11 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  on: { backgroundColor: colors.emeraldBright, borderColor: colors.emeraldBright },
  off: { backgroundColor: colors.surface1, borderColor: derived.controlBorder },
  label: { flex: 1, lineHeight: 21 },
});
