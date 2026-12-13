// Auto Edit, after "Make my video" (TOOL-T4): the stage it's on, the quick
// draft while the full-quality render finishes, then the finished edit with
// Save, Share and Open in editor (it's an editor project). Polls the status;
// leaving is fine, the edit keeps going and lands in Projects.

import { ApiError } from "@clipiro/shared";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Arrive } from "@/motion/page";
import { Button, EmptyState, Header, ProgressBar, SkeletonCard, useToast } from "@/components";
import { autoEdit } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { colors, radius, text, type } from "@/theme";
import { Enter } from "@/motion/pieces";
import { ScanStrip } from "../create/ScanStrip";
import { openEdit } from "../editor/open";
import { fileErrorMessage } from "../projects/ClipSheet";
import { saveVideoToGallery, shareVideo } from "../projects/clipFiles";

const POLL_MS = 4000;
const STAGE: Record<string, string> = {
  transcribing: "Listening to your take",
  planning: "Planning the edit",
  broll: "Finding B-roll",
  assembling: "Cutting the best parts",
  rendering: "Rendering your video",
  uploading: "Saving your video",
  done: "Done",
};

export function AutoEditResultScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { projectId = "" } = useLocalSearchParams<{ projectId?: string }>();
  const [busy, setBusy] = useState<"save" | "share" | null>(null);
  const status = useQuery({
    queryKey: ["auto-edit", "status", projectId],
    queryFn: () => autoEdit.status(projectId),
    refetchInterval: (q) => (q.state.data && q.state.data.status !== "processing" ? false : POLL_MS),
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });
  const back = () => (router.canGoBack() ? router.back() : router.replace("/create"));
  const s = status.data;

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
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Header title={s?.title ?? "Auto Edit"} subtitle="Auto Edit" onBack={back} />
      </View>
      {status.isPending ? (
        <View style={styles.body}>
          <SkeletonCard lines={3} />
        </View>
      ) : status.isError ? (
        <EmptyState tone="error" title="Couldn’t load this edit" body={apiErrorMessage(status.error)} action={{ label: "Try again", onPress: () => status.refetch() }} />
      ) : s!.status === "failed" ? (
        <EmptyState tone="error" title="This edit didn’t work" body={`${s!.failureReason ?? "Something went wrong."} Your Clip Minutes and credits were refunded.`} action={{ label: "Try another take", onPress: () => router.replace("/create/auto-edit") }} />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          {s!.status === "processing" ? (
            <Arrive style={styles.working} accessibilityLiveRegion="polite">
              <ScanStrip running={!status.isRefetchError} />
              <Enter key={s!.stage}>
                <Text style={type(15, "semibold")}>{STAGE[s!.stage] ?? "Editing"}…</Text>
              </Enter>
              <ProgressBar value={s!.progress} label="Auto Edit progress" live={!status.isRefetchError} />
              <Text style={text.caption}>A few minutes. You can leave: it keeps going and shows up in Projects.</Text>
            </Arrive>
          ) : null}
          {s!.videoUrl || s!.draftUrl ? <Preview uri={(s!.videoUrl ?? s!.draftUrl)!} draft={!s!.videoUrl} /> : null}
          {s!.status === "completed" && s!.videoUrl ? (
            <Arrive style={{ gap: 8 }}>
              <Button label="Open in editor" icon="editor" iconPosition="start" fullWidth onPress={() => openEdit(s!.projectId)} />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button label="Save" icon="download" iconPosition="start" variant="secondary" size="md" style={{ flex: 1 }} loading={busy === "save"} onPress={() => void act("save", () => saveVideoToGallery(s!.videoUrl!, `${s!.title}.mp4`), "Saved to your gallery.")} />
                <Button label="Share" icon="social" iconPosition="start" variant="secondary" size="md" style={{ flex: 1 }} loading={busy === "share"} onPress={() => void act("share", () => shareVideo(s!.videoUrl!, `${s!.title}.mp4`, s!.title))} />
              </View>
            </Arrive>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function Preview({ uri, draft }: { uri: string; draft: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
  });
  return (
    <Arrive style={{ gap: 6 }}>
      <View style={styles.preview}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
      </View>
      {draft ? <Text style={text.caption}>Quick draft. The full-quality video replaces it when it’s ready.</Text> : null}
    </Arrive>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 16, paddingTop: 12 },
  body: { padding: 16, gap: 16, paddingBottom: 120 },
  working: { gap: 10, padding: 14, borderRadius: radius.tile, backgroundColor: colors.tint, borderWidth: 1, borderColor: colors.tintBorder },
  preview: { height: 440, borderRadius: radius.tile, overflow: "hidden", backgroundColor: colors.bg },
});
