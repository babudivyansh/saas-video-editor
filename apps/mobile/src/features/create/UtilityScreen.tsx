// The free utilities (TOOL-T6, decision D8: on the server): Video Compressor,
// MP3 Converter and Audio Balancer, on a file from the phone or Assets, with
// the web tools' own options. Free within the web's daily cap; the result is
// saved to Assets and can be saved to the gallery or shared from here.

import { BALANCE_MODES, COMPRESS_QUALITIES, COMPRESS_RESOLUTIONS, MP3_QUALITIES, type UtilityTool } from "@clipiro/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Arrive } from "@/motion/page";
import { Button, EmptyState, FilterPills, Header, OptionList, useToast } from "@/components";
import { assets } from "@/lib/api";
import { startJob } from "@/lib/startJob";
import { colors, text } from "@/theme";
import { fileErrorMessage } from "../projects/ClipSheet";
import { saveVideoToGallery, shareVideo } from "../projects/clipFiles";
import { ActionBar, FileCard, Working, useFileInput, useToolJob } from "./toolKit";

const MB = 1024 * 1024;
const TOOLS: Record<UtilityTool, { name: string; intro: string; accepts: readonly ("video" | "audio")[]; mime: string }> = {
  "video-compressor": { name: "Video compressor", intro: "Make a video smaller to send or post. Pick how small, and the most height it keeps.", accepts: ["video"], mime: "video/mp4" },
  "mp3-converter": { name: "MP3 converter", intro: "Turn a video's sound, or any audio file, into an MP3.", accepts: ["video", "audio"], mime: "audio/mpeg" },
  "audio-balancer": { name: "Audio balancer", intro: "Even out loudness, or put one side's sound in both ears. Saved as an MP3.", accepts: ["video", "audio"], mime: "audio/mpeg" },
};
const LABEL: Record<string, string> = {
  maximum: "Smallest", high: "Small", medium: "Balanced", low: "Better", minimal: "Best",
  minimum: "64 kbps", "mp3-low": "128 kbps", "mp3-medium": "192 kbps", "mp3-high": "256 kbps", "mp3-maximum": "320 kbps",
  original: "Original", "balance-center": "Normalise loudness", "left-only": "Left side to both", "right-only": "Right side to both",
};
const isUtility = (t: string | undefined): t is UtilityTool => !!t && t in TOOLS;

export function UtilityScreen() {
  const { tool } = useLocalSearchParams<{ tool?: string }>();
  const insets = useSafeAreaInsets();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/create"));
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Header title={isUtility(tool) ? TOOLS[tool].name : "Tool"} subtitle={isUtility(tool) ? "Free" : undefined} onBack={back} />
      </View>
      {isUtility(tool) ? <UtilityBody key={tool} tool={tool} /> : <EmptyState icon="sparkle" title="This tool isn’t in the app" body="Find it on clipiro.com." action={{ label: "Back to Create", onPress: () => router.replace("/create") }} />}
    </View>
  );
}

function UtilityBody({ tool }: { tool: UtilityTool }) {
  const toast = useToast();
  const t = TOOLS[tool];
  const spec = { name: t.name, accepts: t.accepts, maxBytes: 500 * MB, maxSec: null };
  const input = useFileInput(spec);
  const job = useToolJob(0);
  const [quality, setQuality] = useState("medium");
  const [resolution, setResolution] = useState<(typeof COMPRESS_RESOLUTIONS)[number]>("original");
  const [mode, setMode] = useState<(typeof BALANCE_MODES)[number]>("balance-center");
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "share" | null>(null);

  const run = async () => {
    setResult(null);
    const done = await job.run(async () =>
      startJob({
        type: "utility",
        tool,
        assetId: await input.assetId(),
        ...(tool !== "audio-balancer" ? { quality } : {}),
        ...(tool === "video-compressor" ? { resolution } : {}),
        ...(tool === "audio-balancer" ? { mode } : {}),
      }),
    );
    if (!done?.result?.assetId) return;
    const asset = await assets.get(done.result.assetId).catch(() => null);
    if (asset?.url) setResult({ url: asset.url, name: asset.name });
    toast("Done. Saved to Assets.", "success");
  };

  const act = async (which: "save" | "share", fn: () => Promise<void>, done?: string) => {
    setBusy(which);
    try {
      await fn();
      if (done) toast(done, "success");
    } catch (e) {
      toast(fileErrorMessage(e), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <ScrollView contentContainerStyle={styles.body}>
        <Arrive><Text style={text.caption}>{t.intro}</Text></Arrive>
        <FileCard input={input} spec={spec} disabled={job.busy} />
        {tool === "video-compressor" ? (
          <>
            <Arrive><Text style={text.label}>Size</Text></Arrive>
            <FilterPills accessibilityLabel="Size" value={quality} onChange={setQuality} options={COMPRESS_QUALITIES.map((q) => ({ value: q, label: LABEL[q]! }))} />
            <Arrive><Text style={text.label}>Most height</Text></Arrive>
            <FilterPills accessibilityLabel="Most height" value={resolution} onChange={setResolution} options={COMPRESS_RESOLUTIONS.map((r) => ({ value: r, label: LABEL[r] ?? r }))} />
          </>
        ) : tool === "mp3-converter" ? (
          <>
            <Arrive><Text style={text.label}>Quality</Text></Arrive>
            <FilterPills accessibilityLabel="Quality" value={quality} onChange={setQuality} options={MP3_QUALITIES.map((q) => ({ value: q, label: LABEL[q === "minimum" ? q : `mp3-${q}`]! }))} />
          </>
        ) : (
          <OptionList accessibilityLabel="Mode" value={mode} onChange={setMode} options={BALANCE_MODES.map((m) => ({ value: m, label: LABEL[m]! }))} />
        )}
        {input.uploading != null ? <Working progress={Math.round(input.uploading * 100)} label="Uploading to Assets…" /> : job.progress != null ? <Working progress={job.progress} label={`${t.name}…`} /> : null}
        {result ? (
          <Arrive style={{ flexDirection: "row", gap: 8 }}>
            <Button label="Save" icon="download" iconPosition="start" variant="secondary" size="md" style={{ flex: 1 }} loading={busy === "save"} onPress={() => void act("save", () => saveVideoToGallery(result.url, result.name), "Saved to your gallery.")} />
            <Button label="Share" icon="social" iconPosition="start" variant="secondary" size="md" style={{ flex: 1 }} loading={busy === "share"} onPress={() => void act("share", () => shareVideo(result.url, result.name, t.name, t.mime))} />
          </Arrive>
        ) : null}
        <Arrive><Text style={[text.caption, { color: colors.fgSubtle }]}>Free, within a daily limit. The result is saved to Assets.</Text></Arrive>
      </ScrollView>
      <ActionBar cost="Free" label={t.name} onPress={() => void run()} loading={job.busy} disabled={!input.source} />
      {input.sheet}
      {job.sheet}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 16, paddingTop: 12 },
  body: { padding: 16, gap: 12, paddingBottom: 140 },
});
