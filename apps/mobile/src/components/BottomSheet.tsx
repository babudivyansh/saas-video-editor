import { useEffect, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMotionOn } from "@/motion/config";
import { Enter } from "@/motion/pieces";
import { colors, derived, radius, type } from "@/theme";
import { IconButton } from "./IconButton";
import { ToastOutlet } from "./Toast";

// Sheet: radius 24 top corners, surface2, lineStrong top border, 40×4 handle
// (design/screens/BN-EdCaptions.html panel). Built on Modal so it works with
// TalkBack focus trapping and the Android back button out of the box.
// Swipe-to-dismiss and snap points come with the editor in Phase 9.
export function BottomSheet({
  visible,
  onClose,
  title,
  scroll = false,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** For content that can outgrow a short phone (or large text): the body scrolls, the title and close button stay. */
  scroll?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {/* Lifts the sheet above the keyboard when it holds a text field. */}
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close sheet" />
        <Rising style={[styles.sheet, { paddingBottom: 16 + insets.bottom + OVERSHOOT }]}>
          <View style={styles.handle} />
          {title ? (
            <View style={styles.head}>
              <Text style={type(17, "bold")} accessibilityRole="header">
                {title}
              </Text>
              <IconButton icon="close" accessibilityLabel="Close" variant="plain" onPress={onClose} />
            </View>
          ) : null}
          {scroll ? (
            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {children}
            </ScrollView>
          ) : (
            <Enter i={1} style={styles.follow}>
              {children}
            </Enter>
          )}
        </Rising>
      </KeyboardAvoidingView>
      <ToastOutlet active={visible} />
    </Modal>
  );
}

/** The sheet's bottom edge sits this far below the screen, so a spring past its mark shows no gap. */
const OVERSHOOT = 40;

/** Springs up from below each time the sheet opens (the Modal mounts it anew). */
function Rising({ style, children }: { style: React.ComponentProps<typeof Animated.View>["style"]; children: ReactNode }) {
  const on = useMotionOn();
  const y = useSharedValue(on ? 420 : 0);
  useEffect(() => {
    y.set(on ? withSpring(0, { damping: 22, stiffness: 210, mass: 0.9 }) : 0);
  }, [on, y]);
  const up = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <Animated.View style={[style, up]} accessibilityViewIsModal>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: derived.scrim },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 12 },
  follow: { gap: 12, flexShrink: 1 },
  sheet: {
    marginBottom: -OVERSHOOT,
    maxHeight: "94%",
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.surface2,
    borderTopWidth: 1,
    borderColor: colors.lineStrong,
    paddingHorizontal: 16,
    gap: 12,
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: radius.pill, backgroundColor: colors.lineStrong, marginTop: 8 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
