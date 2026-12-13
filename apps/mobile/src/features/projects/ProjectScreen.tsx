import { ApiError, SCORE_BUCKETS, scoreSpread, type Clip, type ProjectDetail } from "@clipiro/shared";
import { Image } from "expo-image";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useQueryClient } from "@tanstack/react-query";
import { Enter, Press, useCountUp, useFill } from "@/motion/pieces";
import { BottomSheet, Button, EmptyState, FillSvg, FilterPills, Header, Icon, IconButton, ScoreBadge, ScoreRing, SkeletonCard, StatusBadge, StatusBarScrim, TextField, useToast } from "@/components";
import { projects as projectsApi } from "@/lib/api";
import { imageSource } from "@/lib/images";
import { useScreenPadding } from "@/navigation/insets";
import { colors, derived, radius, text, type } from "@/theme";
import { apiErrorMessage } from "@/lib/errors";
import { saveClipsToGallery, shareClip } from "./clipFiles";
import { ClipSheet, fileErrorMessage } from "./ClipSheet";
import { mmss } from "./format";
import { projectKeys, useProject } from "./queries";
import { gridColumns, useFrameWidth } from "@/navigation/frame";

type Filter = "all" | "ready" | "rendering" | "starred";
const FILTERS = [
  { value: "all", label: "All" },
  { value: "ready", label: "Ready" },
  { value: "rendering", label: "Rendering" },
  { value: "starred", label: "Starred" },
] as const;

const keep = (c: Clip, f: Filter) => f === "all" || (f === "ready" ? c.status === "ready" : f === "rendering" ? c.status === "rendering" || c.status === "queued" : c.favorite);

// design/screens/BN-Insights.html — one AutoClip project and its clips.
export function ProjectScreen() {
  const pad = useScreenPadding();
  const toast = useToast();
  // `clip`: open that clip's sheet (a link from Clipiro AI's hooks card).
  const { projectId, clip: clipParam } = useLocalSearchParams<{ projectId: string; clip?: string }>();
  const project = useProject(projectId ?? "");
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(typeof clipParam === "string" ? clipParam : null);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/projects"));
  const [saving, setSaving] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const qc = useQueryClient();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string>();

  // PROJ-T1: the web's PATCH, so the new name shows there too.
  const rename = async () => {
    if (!projectId || renaming == null) return;
    setRenameBusy(true);
    try {
      const updated = await projectsApi.rename(projectId, { title: renaming });
      qc.setQueryData(projectKeys.detail(projectId), updated);
      void qc.invalidateQueries({ queryKey: projectKeys.all });
      setRenaming(null);
      toast("Project renamed.", "success");
    } catch (e) {
      setRenameError(apiErrorMessage(e));
    } finally {
      setRenameBusy(false);
    }
  };

  const p = project.data;
  // Ranked: highest virality first, unscored after, then generation order.
  const clips = [...(p?.clips ?? [])].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.rank - b.rank);
  const open = clips.find((c) => c.id === openId) ?? null;
  const ready = clips.filter((c) => c.status === "ready");
  const top = ready[0];

  const saveAll = async () => {
    setSaving(`Saving 0 of ${ready.length}…`);
    try {
      await saveClipsToGallery(
        ready.map((c) => c.id),
        (n) => setSaving(`Saving ${n} of ${ready.length}…`),
      );
      toast(`Saved ${ready.length} clip${ready.length === 1 ? "" : "s"} to your gallery.`, "success");
    } catch (e) {
      toast(fileErrorMessage(e), "error");
    } finally {
      setSaving(null);
    }
  };

  const shareTop = async () => {
    if (!top) return;
    setSharing(true);
    try {
      await shareClip(top.id, top.title);
    } catch (e) {
      toast(fileErrorMessage(e), "error");
    } finally {
      setSharing(false);
    }
  };
  const created = p ? new Date(p.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, pad]}>
        <Header
          title={p?.title ?? "Project"}
          subtitle={p ? `${p.kind === "autoclip" ? "AutoClip" : "Editor"} project · ${created}` : undefined}
          onBack={back}
          actions={p ? <IconButton icon="pencil" accessibilityLabel="Rename project" onPress={() => (setRenameError(undefined), setRenaming(p.title))} /> : null}
        />
        {project.isPending ? (
          <>
            <SkeletonCard lines={4} />
            <SkeletonCard lines={2} />
          </>
        ) : project.isError ? (
          project.error instanceof ApiError && project.error.status === 404 ? (
            <EmptyState icon="folder" title="Project not found" body="It may have been deleted." action={{ label: "Back to Projects", onPress: () => router.replace("/projects") }} />
          ) : (
            <EmptyState tone="error" title="Couldn’t load this project" body={apiErrorMessage(project.error)} action={{ label: "Try again", onPress: () => project.refetch() }} />
          )
        ) : clips.length === 0 ? (
          p?.status === "failed" ? (
            <EmptyState
              icon="alert"
              title="This run didn’t finish"
              body="Anything you were charged has been refunded. Try the video again."
              action={{ label: "Try again", onPress: () => router.push("/create/autoclip") }}
            />
          ) : (
            <EmptyState
              icon="clock"
              title="Clips on the way"
              body="We’ll notify you when they’re ready."
              action={p?.kind === "autoclip" ? { label: "See progress", onPress: () => router.push(`/create/run/run_${p.id}` as Href) } : undefined}
            />
          )
        ) : (
          <>
            <Enter style={styles.row}>
              {top ? <TopClip clip={top} onPress={() => setOpenId(top.id)} /> : null}
              <View style={styles.col}>
                <Stats p={p!} />
                <Spread clips={clips} />
              </View>
            </Enter>
            <Enter i={1} style={styles.actions}>
              <Button
                label={saving ?? "Download all ready"}
                onPress={saveAll}
                loading={!!saving}
                disabled={!ready.length || !!saving}
                style={{ flex: 1 }}
              />
              <IconButton icon="social" accessibilityLabel="Share the top clip" size={54} disabled={!top || sharing} onPress={shareTop} />
            </Enter>
            <FilterPills accessibilityLabel="Show clips" options={FILTERS} value={filter} onChange={setFilter} />
            <ClipGrid clips={clips.filter((c) => keep(c, filter))} onOpen={(c) => setOpenId(c.id)} empty={filter === "starred" ? "Star clips to find them here." : "Nothing here right now."} />
          </>
        )}
      </ScrollView>
      <StatusBarScrim />
      <ClipSheet clip={open} onClose={() => setOpenId(null)} />
      <BottomSheet visible={renaming != null} onClose={() => setRenaming(null)} title="Rename project">
        <TextField
          label="Name"
          value={renaming ?? ""}
          onChangeText={(t) => (setRenaming(t), setRenameError(undefined))}
          autoFocus
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={() => void rename()}
          error={renameError}
        />
        <Button label="Save" variant="secondary" size="sm" fullWidth loading={renameBusy} disabled={!renaming?.trim()} onPress={() => void rename()} />
      </BottomSheet>
    </View>
  );
}

function TopClip({ clip, onPress }: { clip: Clip; onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={`Top clip: ${clip.title}, score ${clip.score}, ${mmss(clip.durationSec)}`} style={styles.hero}>
      <Image source={imageSource(clip.thumbnailUrl)} style={StyleSheet.absoluteFill} contentFit="cover" />
      <FillSvg>
        <Defs>
          <LinearGradient id="top" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.3" stopColor={colors.bg} stopOpacity={0.2} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0.92} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#top)" />
      </FillSvg>
      <View style={styles.heroTop}>
        <View style={styles.onPhoto}>
          <StatusBadge label="Ready" tone="success" />
        </View>
        <Text style={type(11, "regular", { mono: true })}>#{clip.rank}</Text>
      </View>
      <View style={styles.heroBottom}>
        <ScoreRing value={clip.score ?? 0} max={99} size={50} label={`Virality score ${clip.score}`} />
        <Text style={type(14, "bold", { lineHeight: 1.25 })} numberOfLines={3}>
          {clip.title}
        </Text>
        <Text style={type(11, "regular", { mono: true, color: colors.fgMuted })}>
          {mmss(clip.durationSec)} · {clip.aspect}
        </Text>
      </View>
    </Press>
  );
}

function Stats({ p }: { p: ProjectDetail }) {
  const total = useCountUp(p.clips.length, 150);
  const n = (s: Clip["status"]) => p.clips.filter((c) => c.status === s).length;
  const parts = [`${n("ready")} ready`, n("rendering") + n("queued") ? `${n("rendering") + n("queued")} rendering` : null, n("failed") ? `${n("failed")} failed` : null].filter(Boolean);
  return (
    <View style={styles.card}>
      <Text style={text.label}>Clips</Text>
      <Text style={type(30, "heavy")}>{total}</Text>
      <Text style={type(11, "regular", { color: colors.fgMuted })}>{parts.join(" · ")}</Text>
    </View>
  );
}

function Spread({ clips }: { clips: Clip[] }) {
  const counts = scoreSpread(clips);
  const max = Math.max(1, ...counts);
  return (
    <View style={styles.card} accessible accessibilityLabel={`Score spread: ${SCORE_BUCKETS.map((b, i) => `${b.label} ${counts[i]}`).join(", ")}`}>
      <Text style={text.label}>Score spread</Text>
      <View style={styles.bars}>
        {SCORE_BUCKETS.map((b, i) => (
          <View key={b.label} style={styles.barCol}>
            <SpreadBar i={i} height={Math.max(4, (70 * (counts[i] ?? 0)) / max)} color={i < 2 ? colors.emeraldBright : colors.surface3} />
            <Text style={type(11, "regular", { color: colors.fgSubtle })} maxFontSizeMultiplier={1.2}>
              {b.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function SpreadBar({ i, height, color }: { i: number; height: number; color: string }) {
  const up = useFill(1, 200 + i * 70);
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleY: up.value }] }));
  return <Animated.View style={[styles.bar, { height, backgroundColor: color, transformOrigin: "bottom" }, grow]} />;
}

export function ClipGrid({ clips, onOpen, empty }: { clips: Clip[]; onOpen: (c: Clip) => void; empty: string }) {
  // Pixel sizes: a % width + aspectRatio gives the tiles no height on Android.
  const width = useFrameWidth();
  const cols = gridColumns(width, 3, 150);
  const tileW = Math.floor((width - 32 - (cols - 1) * 8) / cols);
  if (!clips.length) return <Text style={[text.caption, { paddingVertical: 16 }]}>{empty}</Text>;
  return (
    <View style={styles.grid}>
      {clips.map((c, i) => (
        <Enter key={c.id} i={i + 1}>
        <Press
          onPress={() => onOpen(c)}
          accessibilityRole="button"
          accessibilityLabel={`${c.title}${c.score != null ? `, score ${c.score}` : ""}, ${c.status}${c.favorite ? ", starred" : ""}`}
          style={[styles.tile, { width: tileW, height: Math.round((tileW * 14) / 9) }]}
        >
          <Image source={imageSource(c.thumbnailUrl)} style={StyleSheet.absoluteFill} contentFit="cover" />
          <FillSvg>
            <Defs>
              <LinearGradient id={`g-${c.id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0.5" stopColor={colors.bg} stopOpacity={0} />
                <Stop offset="1" stopColor={colors.bg} stopOpacity={0.85} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#g-${c.id})`} />
          </FillSvg>
          <View style={styles.tileTop}>
            {c.score != null ? <ScoreBadge score={c.score} compact /> : <View />}
            {c.status === "rendering" || c.status === "queued" ? <View style={styles.onPhoto}><StatusBadge label="Rendering" tone="info" /></View> : c.status === "failed" ? <View style={styles.onPhoto}><StatusBadge label="Failed" tone="error" /></View> : c.favorite ? <Icon name="star" size={16} color={colors.warning} filled /> : null}
          </View>
          <Text style={[styles.tileTitle, type(12, "semibold", { lineHeight: 1.25 })]} numberOfLines={2}>
            {c.title}
          </Text>
        </Press>
        </Enter>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 16, gap: 12 },
  row: { flexDirection: "row", gap: 10 },
  col: { flex: 1, gap: 10 },
  hero: { flex: 1, minHeight: 300, borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface3 },
  heroTop: { position: "absolute", left: 14, right: 14, top: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heroBottom: { position: "absolute", left: 14, right: 14, bottom: 14, gap: 6 },
  card: { padding: 14, gap: 10, borderRadius: radius.card, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  bars: { height: 92, flexDirection: "row", alignItems: "flex-end", gap: 5 },
  barCol: { flex: 1, alignItems: "center", gap: 6 },
  bar: { width: "100%", borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  actions: { flexDirection: "row", gap: 10, alignItems: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { borderRadius: radius.tile, overflow: "hidden", backgroundColor: colors.surface3 },
  onPhoto: { borderRadius: radius.pill, backgroundColor: derived.overlay },
  tileTop: { position: "absolute", left: 6, right: 6, top: 6, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tileTitle: { position: "absolute", left: 8, right: 8, bottom: 8 },
});
