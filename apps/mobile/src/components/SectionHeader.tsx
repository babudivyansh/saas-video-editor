import { StyleSheet, Text } from "react-native";
import { Arrive } from "@/motion/page";
import { Press } from "@/motion/pieces";
import { colors, text, type } from "@/theme";

// 11px uppercase label with an optional emerald link on the right
// ("TOOLS · All →", "VOICEOVERS · My voices").
export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: { label: string; onPress: () => void; accessibilityLabel?: string };
}) {
  return (
    <Arrive style={styles.row}>
      <Text style={text.label} accessibilityRole="header">
        {title}
      </Text>
      {action && (
        <Press
          onPress={action.onPress}
          accessibilityRole="link"
          accessibilityLabel={action.accessibilityLabel ?? action.label}
          style={styles.action}
        >
          <Text style={type(12, "medium", { color: colors.emeraldBright })}>{action.label}</Text>
        </Press>
      )}
    </Arrive>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  action: { minHeight: 44, justifyContent: "center", paddingLeft: 12 },
});
