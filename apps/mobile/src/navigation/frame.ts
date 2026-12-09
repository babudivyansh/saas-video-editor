import { useWindowDimensions, type ViewStyle } from "react-native";
import { colors } from "@/theme";

// Tablets and unfolded foldables. The designs are drawn for a 412 dp phone;
// on a wide screen the app keeps one centred column (the root Stack's
// contentStyle) instead of stretching every card and line across, and grids
// add columns to fill it. Android 16 runs apps in landscape on large screens
// whatever app.json's "portrait" says, so this is what a tablet gets.

/** Wider than this is a tablet (Android's own large-screen line). */
export const TABLET_MIN_WIDTH = 600;
/** The widest the app's column gets. */
export const FRAME_MAX_WIDTH = 840;
/** The widest the floating tab bar gets. */
export const TAB_BAR_MAX_WIDTH = 520;

/** contentStyle for a Stack: full width on a phone, a centred column on a tablet. */
export const FRAME_STYLE: ViewStyle = { backgroundColor: colors.bg, width: "100%", maxWidth: FRAME_MAX_WIDTH, alignSelf: "center" };
/** contentStyle for a screen that wants every pixel (the editor). */
export const FULL_WIDTH_STYLE: ViewStyle = { backgroundColor: colors.bg, width: "100%", maxWidth: undefined };

/** The width screens are laid out in: the window, capped at the column. */
export function useFrameWidth(): number {
  return Math.min(useWindowDimensions().width, FRAME_MAX_WIDTH);
}

/** How many tiles of at least `minTile` fit across `width` (after 16 dp padding each side), never fewer than `phone`. */
export function gridColumns(width: number, phone: number, minTile: number): number {
  return Math.max(phone, Math.floor((width - 32) / minTile));
}
