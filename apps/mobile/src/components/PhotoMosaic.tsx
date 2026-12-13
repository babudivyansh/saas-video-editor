import { StyleSheet, View } from "react-native";
import { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { PhotoColumns } from "@/motion/PhotoColumns";
import { FillSvg } from "./FillSvg";
import { colors } from "@/theme";

// The wall of clip thumbnails behind Splash, onboarding and auth
// (design/screens/Main.html, E-*.html): three columns that never stop moving
// (src/motion/PhotoColumns.tsx). Purely decorative: hidden from screen
// readers. Photos are the design's samples (assets/images), placeholders
// until real creator content exists.
export function PhotoMosaic({
  height,
  tile = 210,
  opacity = 0.75,
  fade = "bottom",
}: {
  /** Height of the mosaic area; the wall is clipped to it. */
  height: number;
  /** Tile height: 250 Splash, 210 onboarding, 180 auth. */
  tile?: number;
  opacity?: number;
  /**
   * "bottom" = clear middle, fades into the page below (onboarding);
   * "veil" = dimmed from the top, solid by `height - 20` (auth, behind the card);
   * "radial" = darkened centre (Splash).
   */
  fade?: "bottom" | "veil" | "radial";
}) {
  return (
    <View style={[styles.wrap, { height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <PhotoColumns height={height} tile={tile} style={{ opacity }} />
      <PhotoFade height={height} fade={fade} />
    </View>
  );
}

/** The darkening over the wall, on its own. */
export function PhotoFade({ height, fade = "bottom" }: { height: number; fade?: "bottom" | "veil" | "radial" }) {
  return (
    <View style={[styles.wrap, { height, pointerEvents: "none" }]}>
      <FillSvg>
        <Defs>
          {fade === "bottom" ? (
            // Design: rgba(bg,.55) 0% → 0 at 18% → 0 at 40% → solid bg at the bottom.
            <LinearGradient id="g" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.bg} stopOpacity={0.55} />
              <Stop offset="0.18" stopColor={colors.bg} stopOpacity={0} />
              <Stop offset="0.4" stopColor={colors.bg} stopOpacity={0} />
              <Stop offset="1" stopColor={colors.bg} stopOpacity={1} />
            </LinearGradient>
          ) : fade === "veil" ? (
            // Design: rgba(bg,.3) 0% → solid bg 20pt above the bottom edge.
            <LinearGradient id="g" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.bg} stopOpacity={0.3} />
              <Stop offset={(height - 20) / height} stopColor={colors.bg} stopOpacity={1} />
            </LinearGradient>
          ) : (
            <RadialGradient id="g" cx="50%" cy="48%" r="60%">
              <Stop offset="0" stopColor={colors.bg} stopOpacity={0.92} />
              <Stop offset="1" stopColor={colors.bg} stopOpacity={0.35} />
            </RadialGradient>
          )}
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#g)" />
      </FillSvg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, top: 0, overflow: "hidden" },
});
