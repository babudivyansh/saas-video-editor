import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg from "react-native-svg";

/**
 * An SVG layer (a gradient over a photo) that covers its whole parent.
 * Since React Native 0.88 a "100%" size on an absolutely placed child is
 * measured inside the parent's padding, so an Svg laid straight into a padded
 * card stopped short of its right and bottom edges (found on a phone,
 * 2026-12-13). The wrapper is sized by its insets, and has no padding.
 */
export function FillSvg({ children }: { children: ReactNode }) {
  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        {children}
      </Svg>
    </View>
  );
}
