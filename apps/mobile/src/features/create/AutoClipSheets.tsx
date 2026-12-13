import {
  CAPTION_FAMILIES,
  CAPTION_TEMPLATE_CATALOG,
  PLAN_LABEL,
  planAtLeast,
  CLIP_LENGTHS,
  FACECAM_SPEAKER_MODES,
  MAX_INSTRUCTIONS_CHARS,
  APP_SOURCE_HOSTS,
  APP_SOURCE_HOSTS_LABEL,
  appLinkProblem,
  formatHours,
  type AspectRatio,
  type AutoClipSettings,
  type AutoClipSource,
  type CaptionTemplate,
  type PlanTier,
} from "@clipiro/shared";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Press } from "@/motion/pieces";
import { BottomSheet, Button, FilterPills, Icon, OptionList, SegmentedControl, Stepper, TextField, Toggle } from "@/components";
import { imageSource } from "@/lib/images";
import { colors, radius, text, type } from "@/theme";
import { useAutoClipDraft } from "./draft";
import type { CreateContext } from "./queries";

// The sheets behind AutoClip's tiles. None are drawn in the designs; they're
// composed from the system (BottomSheet, OptionList, Toggle, Stepper).

/** A caption template's highlight colour (#rrggbb, from the shared template library). */
export function highlightColor(hex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : colors.emeraldBright;
}

/**
 * Upper-cases in JS: Android measures text *before* textTransform, so an
 * uppercase word in a heavy weight gets clipped ("WATC").
 */
export const caps = (word: string, upper: boolean) => (upper ? word.toUpperCase() : word);

/** Scrollable body for long sheets, capped so the sheet never covers the whole screen. */
function SheetBody({ children }: { children: React.ReactNode }) {
  const { height } = useWindowDimensions();
  return (
    <ScrollView style={{ maxHeight: height * 0.7 }} contentContainerStyle={{ gap: 16, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function LinkSheet({
  visible,
  hosts = APP_SOURCE_HOSTS,
  onClose,
  onPick,
}: {
  visible: boolean;
  /** The server's list of link hosts (no YouTube in the app, decision D3). */
  hosts?: readonly string[];
  onClose: () => void;
  onPick: (s: AutoClipSource) => void;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string>();

  // The server reads the title and length when the run starts (and checks
  // minutes then), so the phone only validates the link.
  const submit = () => {
    const problem = appLinkProblem(url, hosts);
    if (problem) return setError(problem);
    setError(undefined);
    onPick({ kind: "link", url: url.trim(), title: null, durationSec: null });
    setUrl("");
  };

  const close = () => {
    setUrl("");
    setError(undefined);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={close} title="Paste a link">
      <TextField
        label="Video link"
        leadingIcon="link"
        value={url}
        onChangeText={(t) => {
          setUrl(t);
          setError(undefined);
        }}
        placeholder="https://vimeo.com/…"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="go"
        onSubmitEditing={submit}
        error={error}
        helper={`${APP_SOURCE_HOSTS_LABEL}. Live streams can't be clipped.`}
      />
      <Button label="Use this link" variant="secondary" size="sm" fullWidth onPress={submit} />
    </BottomSheet>
  );
}

export function AssetSheet({
  visible,
  assets,
  onClose,
  onPick,
}: {
  visible: boolean;
  assets: CreateContext["videoAssets"];
  onClose: () => void;
  onPick: (a: CreateContext["videoAssets"][number]) => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="From Assets">
      {assets.length === 0 ? (
        <Text style={[text.caption, { paddingVertical: 16 }]}>No videos in your Assets yet. Upload one, or paste a link.</Text>
      ) : (
        <SheetBody>
          {assets.map((a) => (
            <Press
              key={a.id}
              onPress={() => onPick(a)}
              accessibilityRole="button"
              accessibilityLabel={`${a.title}, ${formatHours(a.durationSec)}`}
              style={({ pressed }) => [styles.assetRow, pressed && { backgroundColor: colors.surface3 }]}
            >
              {a.thumbnailUrl ? (
                <Image source={imageSource(a.thumbnailUrl)} style={styles.assetThumb} contentFit="cover" />
              ) : (
                <View style={[styles.assetThumb, { alignItems: "center", justifyContent: "center", backgroundColor: colors.tint }]}>
                  <Icon name="film" size={18} color={colors.emeraldBright} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={type(14, "semibold")} numberOfLines={1}>
                  {a.title}
                </Text>
                <Text style={type(12, "regular", { color: colors.fgMuted })}>{formatHours(a.durationSec)}</Text>
              </View>
              <Icon name="chevronRight" size={18} color={colors.fgMuted} />
            </Press>
          ))}
        </SheetBody>
      )}
    </BottomSheet>
  );
}

export function ClipLengthSheet({
  visible,
  value,
  onClose,
  onChange,
}: {
  visible: boolean;
  value: AutoClipSettings["clipLength"];
  onClose: () => void;
  onChange: (v: AutoClipSettings["clipLength"]) => void;
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Clip length">
      <OptionList
        accessibilityLabel="Clip length"
        value={value}
        onChange={(v) => {
          onChange(v);
          onClose();
        }}
        options={CLIP_LENGTHS.map((l) => ({ value: l.id, label: l.label, detail: `${l.min}–${l.max} seconds each` }))}
      />
    </BottomSheet>
  );
}

const RATIOS: { value: AspectRatio; label: string; detail: string }[] = [
  { value: "9:16", label: "9:16", detail: "Vertical, for Shorts and Reels" },
  { value: "4:5", label: "4:5", detail: "Feed posts, 1080 × 1350: the tallest Instagram and Facebook feeds show in full" },
  { value: "1:1", label: "1:1", detail: "Square, for feeds" },
  { value: "16:9", label: "16:9", detail: "Widescreen, for YouTube" },
];

export function RatioSheet({ visible, value, onClose, onChange }: { visible: boolean; value: AspectRatio; onClose: () => void; onChange: (v: AspectRatio) => void }) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Ratio">
      <OptionList
        accessibilityLabel="Ratio"
        value={value}
        onChange={(v) => {
          onChange(v);
          onClose();
        }}
        options={RATIOS}
      />
    </BottomSheet>
  );
}

export function CaptionSheet({
  visible,
  value,
  plan,
  onClose,
  onChange,
}: {
  visible: boolean;
  value: string | null;
  /** The user's plan; templates above it show the plan they need. */
  plan: PlanTier;
  onClose: () => void;
  onChange: (v: string | null) => void;
}) {
  const [lastOn, setLastOn] = useState(value ?? "clean");
  const on = value !== null;
  // Two per row, grouped under each family heading.
  const sections = CAPTION_FAMILIES.map((f) => {
    const list = CAPTION_TEMPLATE_CATALOG.filter((t) => t.family === f.id);
    const rows: CaptionTemplate[][] = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
    return { family: f, rows };
  }).filter((s) => s.rows.length > 0);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Captions">
      <View style={styles.toggleRow}>
        <Text style={[type(15, "semibold"), { flex: 1 }]}>Add captions</Text>
        <Toggle accessibilityLabel="Add captions" value={on} onValueChange={(next) => onChange(next ? lastOn : null)} />
      </View>
      {on ? (
        <SheetBody>
          <Text style={text.caption}>Creator and Pro styles need that plan.</Text>
          {sections.map(({ family, rows }) => (
          <View key={family.id} style={{ gap: 10 }}>
          <Text style={type(12, "bold", { color: colors.fgMuted, tracking: 0.04 })}>{family.name.toUpperCase()}</Text>
          {rows.map((row) => (
            <View key={row.map((r) => r.id).join()} style={styles.styleRow}>
              {row.map((t) => {
                const sel = t.id === value;
                return (
                  <Press
                    key={t.id}
                    onPress={() => {
                      setLastOn(t.id);
                      onChange(t.id);
                    }}
                    accessibilityRole="radio"
                    aria-checked={sel}
                    accessibilityLabel={`${t.name}${planAtLeast(plan, t.tier) ? "" : `, needs ${PLAN_LABEL[t.tier]}`}`}
                    style={[styles.styleCard, sel && styles.styleOn]}
                  >
                    <View style={styles.styleSample}>
                      <Text style={styles.sampleWord}>{caps("Watch", t.look.uppercase)}</Text>
                      <Text
                        style={[
                          styles.sampleWord,
                          t.look.highlight ? { backgroundColor: highlightColor(t.look.highlight), color: colors.bg, paddingHorizontal: 4, borderRadius: 4 } : null,
                        ]}
                      >
                        {caps("this", t.look.uppercase)}
                      </Text>
                    </View>
                    <View style={styles.styleFoot}>
                      <Text style={[type(13, "semibold"), { flex: 1 }]} numberOfLines={1}>
                        {t.name}
                      </Text>
                      {t.tier !== "free" ? (
                        <Text style={type(10, "bold", { color: planAtLeast(plan, t.tier) ? colors.fgMuted : colors.warning, tracking: 0.04 })}>
                          {PLAN_LABEL[t.tier].toUpperCase()}
                        </Text>
                      ) : null}
                    </View>
                  </Press>
                );
              })}
              {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
            </View>
          ))}
          </View>
          ))}
        </SheetBody>
      ) : (
        <Text style={[text.caption, { paddingVertical: 8 }]}>Clips will have no captions. You can add them later in the editor.</Text>
      )}
    </BottomSheet>
  );
}

const MOTION = [
  { value: "balanced", label: "Balanced" },
  { value: "minimal", label: "Minimal" },
  { value: "dynamic", label: "Dynamic" },
  { value: "cinematic", label: "Cinematic" },
] as const;
const ZOOM = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
] as const;
// lib/zoom-style.ts: the server knows these two.
const ZOOM_STYLE = [
  { value: "jump", label: "Jump cut" },
  { value: "smooth", label: "Smooth push" },
] as const;
const SPEAKER = [
  { value: "auto", label: "Auto" },
  { value: "single", label: "Single" },
  { value: "split", label: "Split" },
  { value: "active", label: "Active" },
  { value: "gaming", label: "Facecam + game" },
  { value: "gaming_pip", label: "Game + cam" },
  { value: "fit", label: "Full frame" },
] as const;

/** Where the facecam box is, in words: a corner, or "custom". */
export function facecamSummary(b: AutoClipSettings["facecamBox"]): string {
  if (!b) return "Found automatically";
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const edge = (v: number, lo: string, hi: string) => (v < 0.34 ? lo : v > 0.66 ? hi : "");
  const where = [edge(cy, "Top", "Bottom"), edge(cx, "left", "right")].filter(Boolean).join("-");
  return where.includes("-") ? where : "Custom position";
}

export function AdvancedSheet({ visible, plan, onClose }: { visible: boolean; plan: PlanTier; onClose: () => void }) {
  const { settings: s, update, resetAdvanced } = useAutoClipDraft();
  // Same as the web panel: the box only applies to the gaming layouts at 9:16.
  const usesFacecam = (FACECAM_SPEAKER_MODES as readonly string[]).includes(s.speakerMode);
  const canPickFacecam = usesFacecam && s.aspectRatio === "9:16";
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Advanced">
      <SheetBody>
        <Group title="Framing">
          <ToggleRow label="Smart auto reframe" detail="Keeps the speaker in frame" value={s.smartAutoReframe} onChange={(smartAutoReframe) => update({ smartAutoReframe })} />
          <Field label="Camera motion">
            <FilterPills accessibilityLabel="Camera motion" options={MOTION} value={s.reframingPreset} onChange={(reframingPreset) => update({ reframingPreset })} />
          </Field>
          <Field label="Zoom strength">
            <SegmentedControl accessibilityLabel="Zoom strength" options={ZOOM} value={s.zoomStrength} onChange={(zoomStrength) => update({ zoomStrength })} />
          </Field>
          <Field label="Zoom style">
            <SegmentedControl accessibilityLabel="Zoom style" options={ZOOM_STYLE} value={s.zoomStyle} onChange={(zoomStyle) => update({ zoomStyle })} />
            <Text style={text.caption}>Jump cut snaps closer on key lines. Smooth push eases in.</Text>
          </Field>
          <Field label="Speaker mode">
            <FilterPills accessibilityLabel="Speaker mode" options={SPEAKER} value={s.speakerMode} onChange={(speakerMode) => update({ speakerMode })} />
          </Field>
          {canPickFacecam ? (
            <Press
              onPress={() => {
                onClose();
                router.push("/create/facecam");
              }}
              accessibilityRole="button"
              accessibilityLabel={`Facecam position, ${facecamSummary(s.facecamBox)}. Tap to adjust`}
              style={({ pressed }) => [styles.linkRow, pressed && { opacity: 0.8 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={type(15, "medium")}>Facecam position</Text>
                <Text style={type(12, "regular", { color: colors.fgMuted })}>{facecamSummary(s.facecamBox)} · tap to adjust</Text>
              </View>
              <Icon name="chevronRight" size={18} color={colors.fgMuted} />
            </Press>
          ) : usesFacecam ? (
            <Text style={text.caption}>Gaming layouts are made for 9:16. At {s.aspectRatio} the clip shows the full frame.</Text>
          ) : null}
          <Field label="Smoothness">
            <Stepper size="md" label="Smoothness" value={s.smoothness} min={0} max={100} step={5} onChange={(smoothness) => update({ smoothness })} />
          </Field>
          <Field label="Tracking speed">
            <Stepper size="md" label="Tracking speed" value={s.trackingSpeed} min={0} max={100} step={5} onChange={(trackingSpeed) => update({ trackingSpeed })} />
          </Field>
        </Group>
        <Group title="Cuts">
          <ToggleRow label="Remove silences" value={s.removeSilence} onChange={(removeSilence) => update({ removeSilence })} />
          {s.removeSilence ? (
            <Field label="Silence longer than">
              <Stepper
                size="md"
                label="Silence threshold"
                value={s.silenceThresholdMs}
                min={200}
                max={1000}
                step={50}
                format={(v) => `${v} ms`}
                onChange={(silenceThresholdMs) => update({ silenceThresholdMs })}
              />
            </Field>
          ) : null}
          <ToggleRow label="Remove filler words" detail="“um”, “uh”, “like”…" value={s.removeFillers} onChange={(removeFillers) => update({ removeFillers })} />
        </Group>
        {plan === "studio" ? (
          <Group title="Extras">
            <ToggleRow
              label="AI video B-roll"
              detail="Short AI video cutaways instead of AI images (can add a few minutes)"
              value={s.aiVideoBroll}
              onChange={(aiVideoBroll) => update({ aiVideoBroll })}
            />
          </Group>
        ) : null}
        <Group title="Instructions">
          <View style={styles.textareaWrap}>
            <TextInput
              value={s.instructions}
              onChangeText={(instructions) => update({ instructions })}
              placeholder="e.g. Focus on the funding story; skip the intro"
              placeholderTextColor={colors.fgSubtle}
              selectionColor={colors.emeraldBright}
              cursorColor={colors.emeraldBright}
              accessibilityLabel="Instructions for the AI"
              multiline
              maxLength={MAX_INSTRUCTIONS_CHARS}
              style={styles.textarea}
            />
          </View>
          <Text style={[text.caption, { textAlign: "right" }]}>
            {s.instructions.length} / {MAX_INSTRUCTIONS_CHARS}
          </Text>
        </Group>
        <Button label="Reset to defaults" variant="ghost" size="md" icon="refresh" iconPosition="start" onPress={resetAdvanced} />
      </SheetBody>
    </BottomSheet>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <Text style={text.label} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={type(13, "medium", { color: colors.fgMuted })}>{label}</Text>
      {children}
    </View>
  );
}

function ToggleRow({ label, detail, value, onChange }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1 }}>
        <Text style={type(15, "medium")}>{label}</Text>
        {detail ? <Text style={type(12, "regular", { color: colors.fgMuted })}>{detail}</Text> : null}
      </View>
      <Toggle accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  assetRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, padding: 8, borderRadius: radius.tile, backgroundColor: colors.surface1 },
  assetThumb: { width: 48, height: 48, borderRadius: 10 },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.tile, backgroundColor: colors.surface1 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  styleRow: { flexDirection: "row", gap: 10 },
  styleCard: { flex: 1, borderRadius: radius.tile, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  styleOn: { borderColor: colors.emeraldBright },
  styleSample: { height: 72, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 4, backgroundColor: colors.surface3 },
  sampleWord: type(15, "heavy"),
  styleFoot: { flexDirection: "row", alignItems: "center", gap: 6, padding: 10, minHeight: 44 },
  textareaWrap: { borderRadius: radius.tile, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.lineStrong },
  textarea: { ...type(15, "regular", { lineHeight: 1.5 }), minHeight: 96, padding: 14, textAlignVertical: "top" },
});
