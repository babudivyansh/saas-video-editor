// screen: BN-PhotoEditor (TOOL-T2)
//
// Change a photo by describing it, with the web's photo-edit tool: "edit"
// runs the Auto model (Gemini 2.5 Flash Image, 2 credits); the quick chips
// are presets (remove background, upscale 2×, expand to 9:16, or a ready
// instruction). The result is saved to AI Assets, where it can be reported.
// Not in the app yet, on purpose: "Remove object" needs a painted mask
// (the web's Erase); describe what to remove instead.

import { ApiError, PLAN_LABEL, planAtLeast, photoEditCredits, type PhotoEditAppAction } from "@clipiro/shared";
import { Image } from "expo-image";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Arrive, Wipe } from "@/motion/page";
import { Button, Chip, Header, useToast } from "@/components";
import { assets } from "@/lib/api";
import { imageSource } from "@/lib/images";
import { startJob } from "@/lib/startJob";
import { colors, radius, text, type } from "@/theme";
import { router } from "expo-router";
import { fileErrorMessage } from "../projects/ClipSheet";
import { saveVideoToGallery, shareVideo } from "../projects/clipFiles";
import { openReport } from "../reports/ReportSheet";
import { useCreateContext } from "./queries";
import { ActionBar, FileCard, Results, Working, useFileInput, useToolJob } from "./toolKit";

const SPEC = { name: "Photo editor", accepts: ["image"] as const, maxBytes: 20 * 1024 * 1024, maxSec: null };

type Preset = { id: string; label: string; action: PhotoEditAppAction; prompt?: string; ratio?: "9:16"; upscaleFactor?: 2 };
const PRESETS: Preset[] = [
  { id: "remove-bg", label: "Remove background", action: "remove-bg" },
  { id: "studio", label: "Studio lighting", action: "edit", prompt: "Give this photo soft, even studio lighting. Keep the person and everything else the same." },
  { id: "thumbnail", label: "Thumbnail style", action: "edit", prompt: "Make this a bold YouTube thumbnail: punchy colour, strong contrast, the subject popping. Keep faces the same." },
  { id: "upscale", label: "Upscale 2×", action: "upscale", upscaleFactor: 2 },
  { id: "expand", label: "Expand to 9:16", action: "expand", ratio: "9:16" },
];

export function PhotoEditorScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const ctx = useCreateContext();
  const input = useFileInput(SPEC);
  const [prompt, setPrompt] = useState("");
  const [preset, setPreset] = useState<Preset | null>(null);
  const [result, setResult] = useState<{ before: string | null; after: string; assetId: string; name: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "share" | null>(null);

  const action: PhotoEditAppAction = preset?.action ?? "edit";
  const cost = photoEditCredits(action, preset?.upscaleFactor ?? 2);
  const job = useToolJob(cost);
  const plan = ctx.data?.plan ?? "free";
  const locked = action === "upscale" && !planAtLeast(plan, "creator");
  const instruction = preset?.prompt ?? prompt.trim();
  const ready = !!input.source && !locked && (action !== "edit" || !!instruction);

  const before = input.source?.kind === "asset" ? (input.source.asset.thumbnailUrl ?? input.source.asset.url ?? null) : input.source?.kind === "phone" ? input.source.file.uri : null;

  const run = async () => {
    const done = await job.run(async () =>
      startJob({
        type: "photo-edit",
        action,
        assetId: await input.assetId(),
        ...(action === "edit" ? { prompt: instruction } : {}),
        ...(preset?.ratio ? { ratio: preset.ratio } : {}),
        ...(preset?.upscaleFactor ? { upscaleFactor: preset.upscaleFactor } : {}),
      }),
    );
    if (!done?.result?.assetId) return;
    const asset = await assets.get(done.result.assetId).catch(() => null);
    const after = asset?.url ?? done.result.url;
    if (after) setResult({ before, after, assetId: done.result.assetId, name: asset?.name ?? "photo.png" });
    toast("Edited. Saved to AI Assets.", "success");
  };

  const act = async (which: "save" | "share", fn: () => Promise<void>, done?: string) => {
    setBusy(which);
    try {
      await fn();
      if (done) toast(done, "success");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : fileErrorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Header title="AI Photo Editor" subtitle="Edit a photo by describing the change" onBack={() => (router.canGoBack() ? router.back() : router.replace("/create"))} />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {result ? (
          <Arrive style={{ gap: 8 }}>
            <View style={styles.pair}>
              {result.before ? <Shot label="BEFORE" uri={result.before} /> : null}
              <Shot label="AFTER" uri={result.after} />
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button label="Save" icon="download" iconPosition="start" variant="secondary" size="md" style={{ flex: 1 }} loading={busy === "save"} onPress={() => void act("save", () => saveVideoToGallery(result.after, result.name), "Saved to your gallery.")} />
              <Button label="Share" icon="social" iconPosition="start" variant="secondary" size="md" style={{ flex: 1 }} loading={busy === "share"} onPress={() => void act("share", () => shareVideo(result.after, result.name, "Edited photo", "image/png"))} />
              <Button label="Report" icon="flag" iconPosition="start" variant="ghost" size="md" onPress={() => openReport({ kind: "asset", id: result.assetId, label: "AI image" })} />
            </View>
          </Arrive>
        ) : null}
        <FileCard input={input} spec={SPEC} disabled={job.busy} />
        <Arrive><Text style={text.label}>Describe the change</Text></Arrive>
        <TextInput
          value={preset?.prompt ?? prompt}
          onChangeText={(t) => (setPreset(null), setPrompt(t))}
          placeholder="Make the background a sunset beach, keep my face the same"
          placeholderTextColor={colors.fgSubtle}
          accessibilityLabel="Describe the change"
          multiline
          maxLength={2000}
          editable={!preset || preset.action === "edit"}
          style={styles.prompt}
        />
        <Arrive style={styles.chips} accessibilityLabel="Quick edits">
          {PRESETS.map((p) => (
            <Chip key={p.id} label={p.label} selected={preset?.id === p.id} onPress={() => setPreset(preset?.id === p.id ? null : p)} />
          ))}
        </Arrive>
        {locked ? <Arrive><Text style={type(13, "regular", { color: colors.warning })}>Upscaling is on {PLAN_LABEL.creator} and up.</Text></Arrive> : null}
        <Arrive><Text style={text.caption}>{action === "edit" ? "Model: Auto (Gemini 2.5 Flash Image)" : preset?.label}. Refunded if it fails.</Text></Arrive>
        {input.uploading != null ? <Working progress={Math.round(input.uploading * 100)} label="Uploading to Assets…" /> : job.progress != null ? <Working progress={job.progress} label="Editing your photo…" onCancel={job.cancel} cancelling={job.cancelling} /> : null}
        <Results kind="image" source="photo-edit" title="Latest edits" empty="Your edits show up here, and in AI Assets." />
      </ScrollView>
      <ActionBar cost={`${cost} credit${cost === 1 ? "" : "s"}`} label={action === "edit" ? "Edit photo" : (preset?.label ?? "Edit photo")} onPress={() => void run()} loading={job.busy} disabled={!ready} />
      {input.sheet}
      {job.sheet}
    </View>
  );
}

/** The edited one is uncovered from the top, beside the original. */
function Shot({ label, uri }: { label: string; uri: string }) {
  const [h, setH] = useState(0);
  const photo = <Image source={imageSource(uri)} style={StyleSheet.absoluteFill} contentFit="cover" />;
  return (
    <View style={styles.shot} onLayout={(e) => setH(e.nativeEvent.layout.height)} accessible accessibilityLabel={label === "AFTER" ? "Edited photo" : "Original photo"}>
      {label !== "AFTER" ? photo : h ? (
        <Wipe key={uri} from="top" size={h} style={StyleSheet.absoluteFill}>
          {photo}
        </Wipe>
      ) : null}
      <Text style={styles.tag}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 16, paddingTop: 12 },
  body: { padding: 16, gap: 12, paddingBottom: 140 },
  pair: { flexDirection: "row", gap: 8 },
  shot: { flex: 1, aspectRatio: 3 / 4, borderRadius: radius.tile, overflow: "hidden", backgroundColor: colors.surface3 },
  tag: { ...type(10, "bold", { color: colors.fg, tracking: 0.06 }), position: "absolute", left: 8, top: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.surface1 },
  prompt: { ...type(15, "regular"), minHeight: 88, padding: 12, borderRadius: radius.field, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface1, color: colors.fg, textAlignVertical: "top" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
