import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Icon, ProgressBar, ScoreBadge, type IconName } from "@/components";
import { colors, derived, radius, text, type } from "@/theme";
import { Enter, Float, Pop, useCountUp, useFill, useWordBeat } from "@/motion";
import { heroCard } from "./OnboardingPage";

// The illustration on each onboarding page, laid over the photo wall.
// Positions are the design's (design/screens/E-Welcome … E-Grow); all
// numbers shown are sample data, labelled as such where the design does.

const img = {
  smile: require("../../../assets/images/creator-smile.jpg"),
  portrait: require("../../../assets/images/founder-portrait.jpg"),
  violet: require("../../../assets/images/creator-violet.jpg"),
  studio: require("../../../assets/images/studio-mic.jpg"),
  gym: require("../../../assets/images/gym-lift.jpg"),
};

// ── 1. Welcome: source → output ──────────────────────────────────────────
export function WelcomeHero() {
  return (
    <View style={[styles.abs, { top: 372, left: 24, right: 24 }, styles.twoCols]}>
      <StatCard i={1} label="Source" value="1 video" note="58 min podcast" />
      <StatCard i={3} label="Output" value={12} show={(n) => `${n} clips`} note="Ready to post" />
    </View>
  );
}

/** Pops in; a number counts up to itself (`show` writes it out). */
function StatCard({ i, label, value, show = String, note }: { i: number; label: string; value: string | number; show?: (n: number) => string; note: string }) {
  const n = useCountUp(typeof value === "number" ? value : 0, 350);
  const final = typeof value === "number" ? show(value) : value;
  return (
    <Pop i={i} style={[styles.stat, heroCard]} accessible accessibilityLabel={`${label}: ${final}, ${note}`}>
      <Text style={text.label}>{label}</Text>
      <Text style={type(24, "bold", { tracking: -0.02 })}>{typeof value === "number" ? show(n) : value}</Text>
      <Text style={type(11, "regular", { color: colors.emeraldBright })}>{note}</Text>
    </Pop>
  );
}

function CountingBadge({ score }: { score: number }) {
  return <ScoreBadge score={useCountUp(score, 450)} compact />;
}

// ── 2. Generate: a project with ranked clips ─────────────────────────────
const CLIPS = [
  { src: img.smile, score: 92, len: "0:41" },
  { src: img.portrait, score: 88, len: "0:28" },
  { src: img.violet, score: 81, len: "0:35" },
];

export function GenerateHero() {
  return (
    <Enter style={[styles.abs, { top: 96, left: 24, right: 24 }]}>
    <View
      style={[styles.card, heroCard]}
      accessible
      accessibilityLabel="Sample project Founders Pod episode 42, AutoClip, 3 of 12 clips ready, top hook scores 92, 88 and 81"
    >
      <View style={styles.projectRow}>
        <Image source={img.studio} style={styles.projectThumb} contentFit="cover" />
        <View style={{ flex: 1 }}>
          <Text style={type(15, "bold")} numberOfLines={1}>
            Founders Pod · Ep. 42
          </Text>
          <Text style={type(12, "regular", { color: colors.fgMuted })}>AutoClip · 3 of 12 ready</Text>
        </View>
      </View>
      <ProgressBar value={25} label="3 of 12 clips ready" />
      <View style={styles.clips}>
        {CLIPS.map((c, i) => (
          <Pop key={c.score} i={2 + i * 2} style={styles.clip}>
            <Image source={c.src} style={StyleSheet.absoluteFill} contentFit="cover" />
            <View style={styles.clipScore}>
              <CountingBadge score={c.score} />
            </View>
            <View style={styles.clipLen}>
              <Text style={type(11, "medium", { mono: true })}>{c.len}</Text>
            </View>
          </Pop>
        ))}
      </View>
      <Text style={type(11, "regular", { color: colors.fgSubtle })}>Badge = hook score. Sample data.</Text>
    </View>
    </Enter>
  );
}

// ── 3. Create: a vertical clip with captions + feature chips ──────────────
const CAPTION = ["ONE", "MORE", "REP"];

export function CreateHero() {
  // The spoken word is the lit one, round and round; it rests on the last.
  const said = useWordBeat(CAPTION.length);
  return (
    <>
      <Pop
        style={[styles.abs, styles.phone, heroCard]}
        accessible
        accessibilityLabel="Sample vertical clip with the caption One more rep"
      >
        <Image source={img.gym} style={StyleSheet.absoluteFill} contentFit="cover" />
        <View style={styles.caption}>
          {CAPTION.map((w, i) => (
            <View key={w} style={[styles.captionBox, i === said && styles.captionHighlight]}>
              <Text style={[styles.captionWord, i === said && { color: colors.bg }]} maxFontSizeMultiplier={1}>
                {w}
              </Text>
            </View>
          ))}
        </View>
      </Pop>
      {/* The chips and the burned-in caption are part of the illustration (pinned
          to the photo card), so they don’t grow with the font scale — scaled up
          they cover each other. Their text is still read via accessibilityLabel. */}
      <FeatureChip i={2} icon="captions" label="Captions" style={{ left: 20, top: 150 }} />
      <FeatureChip i={4} icon="crop" label="9:16 reframe" style={{ right: 20, top: 250 }} />
      <FeatureChip i={6} icon="wand" label="Brand kit" style={{ left: 28, top: 305 }} />
    </>
  );
}

function FeatureChip({ i, icon, label, style }: { i: number; icon: IconName; label: string; style: object }) {
  return (
    <Float i={i} style={[styles.abs, style]}>
    <Pop i={i} style={styles.chip} accessible accessibilityLabel={label}>
      <Icon name={icon} size={14} color={colors.emeraldBright} />
      <Text style={type(12, "semibold")} maxFontSizeMultiplier={1}>
        {label}
      </Text>
    </Pop>
    </Float>
  );
}

// ── 4. Grow: results across platforms ────────────────────────────────────
const BARS = [30, 42, 38, 55, 50, 78, 96];

export function GrowHero() {
  return (
    <View style={[styles.abs, { top: 96, left: 24, right: 24, gap: 10 }]}>
      <View style={styles.twoCols}>
        <StatCard i={0} label="Views" value={482} show={(n) => `${(n / 10).toFixed(1)}k`} note="+18% this week" />
        <StatCard i={1} label="Published" value={24} note="3 platforms" />
      </View>
      <Enter i={2}>
      <View
        style={[styles.card, heroCard, { gap: 14 }]}
        accessible
        accessibilityLabel="Sample chart of the last 7 days: views rising, highest on the last two days"
      >
        <View style={styles.chartHead}>
          <Text style={type(13, "semibold")}>Last 7 days</Text>
          <Text style={type(11, "regular", { color: colors.fgSubtle })}>Sample data</Text>
        </View>
        <View style={styles.bars}>
          {BARS.map((h, i) => (
            <Bar key={i} i={i} height={h} color={i >= 5 ? colors.emeraldBright : colors.surface3} />
          ))}
        </View>
      </View>
      </Enter>
    </View>
  );
}

/** Grows up from the baseline, each a beat after the last. */
function Bar({ i, height, color }: { i: number; height: number; color: string }) {
  const [h] = useState(height);
  const up = useFill(1, 260 + i * 70);
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleY: up.value }] }));
  return <Animated.View style={[styles.bar, { height: `${h}%`, backgroundColor: color, transformOrigin: "bottom" }, grow]} />;
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  twoCols: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, padding: 14, borderRadius: radius.tile, gap: 4 },
  card: { padding: 16, borderRadius: radius.card, gap: 12 },
  projectRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  projectThumb: { width: 64, height: 40, borderRadius: 8 },
  clips: { flexDirection: "row", gap: 8 },
  clip: { flex: 1, aspectRatio: 0.72, borderRadius: 12, overflow: "hidden", backgroundColor: colors.surface3 },
  clipScore: { position: "absolute", left: 6, top: 6 },
  clipLen: { position: "absolute", right: 6, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: derived.overlay },
  phone: { left: "50%", marginLeft: -110, top: 60, width: 220, height: 391, borderRadius: radius.card, overflow: "hidden" },
  caption: { position: "absolute", left: 0, right: 0, bottom: 64, flexDirection: "row", justifyContent: "center", alignItems: "center" },
  captionWord: { ...type(22, "heavy", { tracking: -0.01 }), textShadowColor: derived.scrim, textShadowRadius: 10, textShadowOffset: { width: 0, height: 2 } },
  captionBox: { paddingHorizontal: 6, borderRadius: 6 },
  captionHighlight: { backgroundColor: colors.emeraldBright },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: derived.overlay,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  chartHead: { flexDirection: "row", justifyContent: "space-between" },
  bars: { height: 110, flexDirection: "row", alignItems: "flex-end", gap: 8 },
  bar: { flex: 1, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
});
