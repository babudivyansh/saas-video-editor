import { useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { Wipe } from "@/motion/page";
import { Enter, useFill } from "@/motion/pieces";
import { colors, derived, radius, type, withAlpha } from "@/theme";

// Small, dependency-free charts drawn with react-native-svg
// (design/screens/BN-InsOverview.html "Views over time", BN-InsPlatform.html).

/** Filled line chart; `labels` under the x-axis (first / middle / last). */
/** How a series moved, for a chart's spoken label: "rising from 1.2k to 3.4k", "falling…", "steady around…". */
export function describeTrend(values: number[], fmt: (n: number) => string): string {
  if (!values.length) return "no data yet";
  const first = values[0]!;
  const last = values[values.length - 1]!;
  const change = first === 0 ? (last === 0 ? 0 : 1) : (last - first) / Math.abs(first);
  if (Math.abs(change) < 0.02) return `steady around ${fmt(last)}`;
  return `${change > 0 ? "rising" : "falling"} from ${fmt(first)} to ${fmt(last)}`;
}

export function AreaChart({ values, height = 120, labels, label }: { values: number[]; height?: number; labels?: string[]; label: string }) {
  const [w, setW] = useState(0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [values.length > 1 ? (i / (values.length - 1)) * w : w / 2, 6 + (1 - (v - min) / span) * (height - 12)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = pts.length ? `${line} L${w},${height} L0,${height} Z` : "";
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && values.length ? (
          <Wipe from="left" size={w}>
          <Svg width={w} height={height}>
            <Defs>
              <LinearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.emeraldBright} stopOpacity={0.35} />
                <Stop offset="1" stopColor={colors.emeraldBright} stopOpacity={0.03} />
              </LinearGradient>
            </Defs>
            <Path d={area} fill="url(#area)" />
            <Path d={line} stroke={colors.emeraldBright} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          </Svg>
          </Wipe>
        ) : null}
      </View>
      {labels ? (
        <View style={styles.axis}>
          {labels.map((l) => (
            <Text key={l} style={type(11, "regular", { mono: true, color: colors.fgSubtle })}>
              {l}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Slides its row in from the left edge of its own track. */
function Filling({ style, label, children }: { style: object; label: string; children: ReactNode }) {
  const p = useFill(100);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: `${p.value - 100}%` }] }));
  return (
    <View style={{ overflow: "hidden", borderRadius: radius.pill }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Animated.View style={[style, slide]}>{children}</Animated.View>
    </View>
  );
}

function Fill({ i, width }: { i: number; width: `${number}%` }) {
  const p = useFill(100, 150 + i * 60);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: `${p.value - 100}%` }] }));
  return <Animated.View style={[styles.fill, { width }, slide]} />;
}

/** One bar split into coloured shares (views by platform). */
export function ShareBar({ parts }: { parts: { label: string; percent: number; color: string }[] }) {
  return (
    <View style={{ gap: 10 }}>
      <Filling style={styles.share} label={parts.map((p) => `${p.label} ${p.percent}%`).join(", ")}>
        {parts.map((p) => (
          <View key={p.label} style={{ flex: p.percent, backgroundColor: p.color }} />
        ))}
      </Filling>
      <View style={styles.legend}>
        {parts.map((p) => (
          <View key={p.label} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: p.color }]} />
            <Text style={type(12, "regular", { color: colors.fgMuted })}>
              {p.label} {p.percent}%
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Labelled horizontal % bars (audience age), or plain rows (top countries). */
export function PercentBars({ rows, bars = true, stacked = false }: { rows: { label: string; percent: number }[]; bars?: boolean; stacked?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.percent));
  return (
    <View style={{ gap: bars ? 10 : 0 }}>
      {rows.map((r, i) =>
        stacked ? (
          <View key={r.label} style={{ gap: 6 }} accessible accessibilityLabel={`${r.label}: ${r.percent}%`}>
            <View style={styles.stackHead}>
              <Text style={[type(12, "regular"), { flex: 1 }]}>{r.label}</Text>
              <Text style={type(11, "regular", { mono: true, color: colors.fgMuted })}>{r.percent}%</Text>
            </View>
            <View style={styles.track}>
              <Fill i={i} width={`${(r.percent / max) * 100}%`} />
            </View>
          </View>
        ) : bars ? (
          <View key={r.label} style={styles.barRow} accessible accessibilityLabel={`${r.label}: ${r.percent}%`}>
            <Text style={[type(12, "regular", { color: colors.fgMuted }), { width: 48 }]}>{r.label}</Text>
            <View style={styles.track}>
              <Fill i={i} width={`${(r.percent / max) * 100}%`} />
            </View>
            <Text style={[type(11, "regular", { mono: true }), { width: 34, textAlign: "right" }]}>{r.percent}%</Text>
          </View>
        ) : (
          <View key={r.label} style={[styles.listRow, i > 0 && styles.divider]} accessible accessibilityLabel={`${r.label}: ${r.percent}%`}>
            <Text style={[type(13, "regular"), { flex: 1 }]}>{r.label}</Text>
            <Text style={type(12, "regular", { mono: true, color: colors.fgMuted })}>{r.percent}%</Text>
          </View>
        ),
      )}
    </View>
  );
}

export const PROVIDER_COLOR = { youtube: colors.emeraldBright, instagram: colors.info, facebook: colors.warning } as const;

const styles = StyleSheet.create({
  axis: { flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  share: { flexDirection: "row", height: 10, borderRadius: radius.pill, overflow: "hidden", gap: 3 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 2 },
  barRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: derived.chartTrack, overflow: "hidden" },
  fill: { height: "100%", borderRadius: radius.pill, backgroundColor: colors.emeraldBright },
  listRow: { flexDirection: "row", alignItems: "center", minHeight: 40 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  stackHead: { flexDirection: "row", alignItems: "center" },
  heatRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  heatCell: { flex: 1 },
  heatBox: { height: 22, borderRadius: 5 },
  heatBest: { borderWidth: 2, borderColor: colors.fg },
});

/** 7 days × 6 four-hour blocks, darker = more followers online (BN-SocialAudience "When they're online"). */
export function Heatmap({ grid, best, label }: { grid: number[][]; best: { day: number; block: number }; label: string }) {
  const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
  const COLS = ["12a", "4a", "8a", "12p", "4p", "8p"];
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ gap: 4 }}>
      <View style={styles.heatRow}>
        <View style={{ width: 16 }} />
        {COLS.map((c) => (
          <Text key={c} style={[type(10, "regular", { color: colors.fgSubtle }), styles.heatCell, { textAlign: "center" }]}>
            {c}
          </Text>
        ))}
      </View>
      {grid.map((row, d) => (
        <Enter key={d} i={d} style={styles.heatRow}>
          <Text style={[type(10, "regular", { color: colors.fgSubtle }), { width: 16 }]}>{DAYS[d]}</Text>
          {row.map((v, b) => (
            <View
              key={b}
              style={[
                styles.heatCell,
                styles.heatBox,
                { backgroundColor: v < 8 ? derived.chartTrack : withAlpha(colors.emeraldBright, 0.12 + (v / 100) * 0.78) },
                d === best.day && b === best.block && styles.heatBest,
              ]}
            />
          ))}
        </Enter>
      ))}
    </View>
  );
}
