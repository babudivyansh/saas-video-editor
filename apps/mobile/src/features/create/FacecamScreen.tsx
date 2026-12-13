// screen: BN-FacecamPicker
//
// Place the webcam box for AutoClip's gaming layouts, like the web panel's
// FacecamBoxPicker (app/components/auto-clip/FacecamBoxPicker.tsx): drag the
// box to move it, drag its corner to resize, or pick a corner. Nudge buttons
// do the same for TalkBack and fine moves. "Auto-detect" clears the box and
// the server finds the webcam itself.
//
// Differences from the design, on purpose: the frame is the video's first
// frame (a picked file) or its thumbnail (an Assets video), not "frame at
// 0:42", because the app has no playable link for Assets videos; a pasted
// link has no frame at all until it's imported, so the box sits on a plain
// 16:9 frame.

import { facecamBoxSchema, type FacecamBox } from "@clipiro/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { VideoView, useVideoPlayer } from "expo-video";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Arrive } from "@/motion/page";
import { Press } from "@/motion/pieces";
import { Button, FilterPills, Header, Icon, type IconName } from "@/components";
import { colors, radius, text, type, withAlpha } from "@/theme";
import { useAutoClipDraft } from "./draft";
import { useAutoClipContext } from "./queries";

const CORNER_W = 0.24;
const CORNER_H = 0.3;
const MARGIN = 0.02;
/** The web picker's minimum; the server accepts down to 0.03. */
const MIN = 0.05;
const STEP = 0.02;

const CORNERS = [
  { value: "tl", label: "Top left", box: { x: MARGIN, y: MARGIN, w: CORNER_W, h: CORNER_H } },
  { value: "tr", label: "Top right", box: { x: 1 - MARGIN - CORNER_W, y: MARGIN, w: CORNER_W, h: CORNER_H } },
  { value: "bl", label: "Bottom left", box: { x: MARGIN, y: 1 - MARGIN - CORNER_H, w: CORNER_W, h: CORNER_H } },
  { value: "br", label: "Bottom right", box: { x: 1 - MARGIN - CORNER_W, y: 1 - MARGIN - CORNER_H, w: CORNER_W, h: CORNER_H } },
] as const;

const round = (n: number) => Math.round(n * 10_000) / 10_000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Keeps a box inside the frame and at least MIN on each side (same as the web's clampBox). */
export function clampBox(b: FacecamBox): FacecamBox {
  const w = clamp(b.w, MIN, 1);
  const h = clamp(b.h, MIN, 1);
  return { x: round(clamp(b.x, 0, 1 - w)), y: round(clamp(b.y, 0, 1 - h)), w: round(w), h: round(h) };
}

const percent = (n: number) => `${Math.round(n * 100)}%`;

export function FacecamScreen() {
  const insets = useSafeAreaInsets();
  const { source, settings, update } = useAutoClipDraft();
  const ctx = useAutoClipContext();
  const [box, setBox] = useState<FacecamBox | null>(settings.facecamBox ?? CORNERS[3].box);
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  // Where the box was when a drag began (a holder, not state: no re-render).
  const [start] = useState<{ box: FacecamBox | null }>(() => ({ box: null }));

  const aspect = source?.kind === "upload" && source.width && source.height ? source.width / source.height : 16 / 9;
  const thumb = source?.kind === "asset" ? (ctx.data?.videoAssets.find((a) => a.id === source.assetId)?.thumbnailUrl ?? null) : null;
  const fileUri = source?.kind === "upload" ? (source.uri ?? null) : null;

  const onLayout = (e: LayoutChangeEvent) => setFrame({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const drag = (kind: "move" | "resize") =>
    Gesture.Pan()
      .runOnJS(true)
      .minDistance(2)
      .onStart(() => {
        start.box = box;
      })
      .onUpdate((e) => {
        const b = start.box;
        if (!b || !frame.w || !frame.h) return;
        const dx = e.translationX / frame.w;
        const dy = e.translationY / frame.h;
        setBox(clampBox(kind === "move" ? { ...b, x: b.x + dx, y: b.y + dy } : { ...b, w: b.w + dx, h: b.h + dy }));
      });

  const nudge = (dx: number, dy: number, dw = 0, dh = 0) => setBox((b) => (b ? clampBox({ x: b.x + dx, y: b.y + dy, w: b.w + dw, h: b.h + dh }) : b));
  const corner = CORNERS.find((c) => box && Math.abs(c.box.x - box.x) < 0.005 && Math.abs(c.box.y - box.y) < 0.005 && Math.abs(c.box.w - box.w) < 0.005)?.value ?? null;

  // Opened from a link there may be nothing behind this screen.
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/create/autoclip"));

  const save = () => {
    const parsed = box ? facecamBoxSchema.safeParse(box) : null;
    update({ facecamBox: parsed?.success ? parsed.data : null });
    leave();
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Header title="Facecam position" subtitle="Drag the box over your webcam" onBack={leave} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <Arrive style={[styles.frame, { aspectRatio: aspect }]} onLayout={onLayout} accessibilityLabel="Video frame" accessible={false}>
          {fileUri ? <FirstFrame uri={fileUri} /> : thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
          {box && frame.w ? (
            <GestureDetector gesture={drag("move")}>
              <View
                style={[styles.box, { left: box.x * frame.w, top: box.y * frame.h, width: box.w * frame.w, height: box.h * frame.h }]}
                accessibilityLabel={`Facecam box at ${percent(box.x)} from the left, ${percent(box.y)} from the top, ${percent(box.w)} wide. Use the nudge buttons to move it`}
              >
                <Text style={styles.boxLabel}>FACECAM</Text>
                <GestureDetector gesture={drag("resize")}>
                  <View style={styles.handle} hitSlop={14} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                </GestureDetector>
              </View>
            </GestureDetector>
          ) : null}
          {!box ? (
            <View style={styles.autoNote}>
              <Text style={[type(13, "semibold"), { textAlign: "center" }]}>We’ll find your webcam automatically</Text>
              <Text style={[text.caption, { textAlign: "center" }]}>Pick a corner below to place it yourself.</Text>
            </View>
          ) : null}
        </Arrive>
        <Arrive><Text style={text.caption}>
          {fileUri ? "First frame of your video" : thumb ? "Your video’s thumbnail" : "No preview for links until they’re imported. The box still works."}
        </Text></Arrive>

        <Arrive style={{ gap: 6 }}>
          <Text style={type(13, "medium", { color: colors.fgMuted })}>Corner</Text>
          <FilterPills
            accessibilityLabel="Facecam corner"
            options={CORNERS.map(({ value, label }) => ({ value, label }))}
            value={corner ?? ("" as never)}
            onChange={(v) => setBox(CORNERS.find((c) => c.value === v)!.box)}
          />
        </Arrive>

        {box ? (
          <Arrive style={{ gap: 6 }}>
            <Text style={type(13, "medium", { color: colors.fgMuted })}>Nudge</Text>
            <View style={styles.nudges}>
              <Nudge icon="arrowLeft" label="Move left" onPress={() => nudge(-STEP, 0)} />
              <Nudge icon="arrowRight" label="Move right" onPress={() => nudge(STEP, 0)} />
              <Nudge icon="arrowUp" label="Move up" onPress={() => nudge(0, -STEP)} />
              <Nudge icon="arrowDown" label="Move down" onPress={() => nudge(0, STEP)} />
              <Nudge icon="minus" label="Smaller" onPress={() => nudge(0, 0, -STEP, -STEP)} />
              <Nudge icon="plus" label="Bigger" onPress={() => nudge(0, 0, STEP, STEP)} />
            </View>
            <Text style={text.caption}>Nudge buttons for TalkBack and fine moves.</Text>
          </Arrive>
        ) : null}

        <Arrive style={styles.preview}>
          <Icon name="info" size={16} color={colors.info} />
          <Text style={[text.caption, { flex: 1 }]}>
            {settings.speakerMode === "gaming_pip"
              ? "Game + cam: the game fills the frame and your webcam floats in a corner."
              : "Facecam + game: your webcam goes on top, the game below."}
          </Text>
        </Arrive>

        <Arrive style={styles.actions}>
          <Button label="Auto-detect" variant="secondary" size="md" onPress={() => setBox(null)} disabled={!box} />
          <View style={{ flex: 1 }}>
            <Button label="Use this position" size="md" onPress={save} />
          </View>
        </Arrive>
      </ScrollView>
    </View>
  );
}

function FirstFrame({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
    p.pause();
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />;
}

function Nudge({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.nudge, pressed && { backgroundColor: colors.surface3 }]}>
      <Icon name={icon} size={18} color={colors.fg} />
    </Press>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 16, paddingTop: 12 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 16 },
  frame: { width: "100%", borderRadius: radius.tile, overflow: "hidden", backgroundColor: colors.surface3, borderWidth: 1, borderColor: colors.line },
  box: { position: "absolute", borderWidth: 2, borderColor: colors.emeraldBright, backgroundColor: colors.tint, borderRadius: 6, alignItems: "flex-start" },
  boxLabel: { ...type(10, "bold", { color: colors.emeraldBright, tracking: 0.06 }), margin: 4 },
  handle: { position: "absolute", right: -8, bottom: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.emeraldBright, borderWidth: 2, borderColor: colors.bg },
  autoNote: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 4, padding: 16, backgroundColor: withAlpha(colors.bg, 0.55) },
  nudges: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  nudge: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  preview: { flexDirection: "row", gap: 10, padding: 12, borderRadius: radius.tile, backgroundColor: colors.surface1 },
  actions: { flexDirection: "row", gap: 10, alignItems: "center" },
});
