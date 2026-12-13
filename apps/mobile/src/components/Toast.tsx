import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMotionOn } from "@/motion/config";
import { Pop } from "@/motion/pieces";
import { colors, layout, radius, type } from "@/theme";
import { Icon, type IconName } from "./Icon";

// Not in the designs: a surface3 pill above the floating tab bar, with a
// status-coloured icon. Announced to TalkBack as it appears.
const SHOW_MS = 3500;
type Tone = "success" | "error" | "info";
type ToastMsg = { id: number; text: string; tone: Tone };

const ICON: Record<Tone, { name: IconName; color: string }> = {
  success: { name: "check", color: colors.success },
  error: { name: "alert", color: colors.error },
  info: { name: "info", color: colors.info },
};

const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => {});

/**
 * A Modal (every BottomSheet) is its own window, drawn above the app, so a
 * toast in the app's window is hidden behind it: "Saved to your gallery" and
 * every error went unseen while a sheet was open (found on a phone,
 * 2026-12-13). While sheets are open the last one shows the toast instead.
 */
const OutletContext = createContext<{ msg: ToastMsg | null; top: string | null; open: (id: string) => () => void }>({ msg: null, top: null, open: () => () => {} });

/** Goes inside a Modal, last: shows toasts there while the Modal is on top. */
export function ToastOutlet({ active }: { active: boolean }) {
  const id = useId();
  const { msg, top, open } = useContext(OutletContext);
  useEffect(() => (active ? open(id) : undefined), [active, id, open]);
  return active && msg && top === id ? <ToastView key={msg.id} msg={msg} inSheet /> : null;
}

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const [outlets, setOutlets] = useState<string[]>([]);
  const open = useCallback((id: string) => {
    setOutlets((l) => [...l, id]);
    return () => setOutlets((l) => l.filter((x) => x !== id));
  }, []);
  const top = outlets[outlets.length - 1] ?? null;
  const outlet = useMemo(() => ({ msg, top, open }), [msg, top, open]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((text: string, tone: Tone = "info") => {
    clearTimeout(timer.current);
    setMsg({ id: Date.now(), text, tone });
    AccessibilityInfo.announceForAccessibility(text);
    timer.current = setTimeout(() => setMsg(null), SHOW_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={show}>
      <OutletContext.Provider value={outlet}>{children}</OutletContext.Provider>
      {msg && !top && <ToastView key={msg.id} msg={msg} />}
    </ToastContext.Provider>
  );
}

function ToastView({ msg, inSheet = false }: { msg: ToastMsg; inSheet?: boolean }) {
  const insets = useSafeAreaInsets();
  const on = useMotionOn();
  // Comes from its own edge: down from the top in a sheet, up from the bottom elsewhere.
  const y = useSharedValue(on ? (inSheet ? -28 : 28) : 0);
  const seen = useSharedValue(on ? 0 : 1);
  useEffect(() => {
    if (!on) return;
    y.set(withSpring(0, { damping: 14, stiffness: 190, mass: 0.7 }));
    seen.set(withSequence(withTiming(1, { duration: 140 }), withDelay(SHOW_MS - 400, withTiming(0, { duration: 220 }))));
  }, [on, y, seen]);
  const drop = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateY: y.value }] }));
  const icon = ICON[msg.tone];
  return (
    <View
      // A sheet's buttons are at the bottom: there it shows at the top.
      style={[styles.host, { pointerEvents: "none" }, inSheet ? { top: insets.top + 12 } : { bottom: insets.bottom + layout.tabBar.height + layout.tabBar.inset + 12 }]}
    >
      <Animated.View style={[styles.toast, drop]} accessibilityLiveRegion="polite">
        <Pop i={1}>
          <Icon name={icon.name} size={18} color={icon.color} strokeWidth={2.2} />
        </Pop>
        <Text style={[type(14, "medium"), styles.text]}>{msg.text}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: "absolute", left: layout.screenPadding, right: layout.screenPadding, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  text: { flexShrink: 1 },
});
