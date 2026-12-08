// screen: BN-DubSheet (UI/UX plan §4.7, TOOL-T1)
//
// Dub a clip into another language: one of the server's 29 languages, the
// price for this clip ("20 AI credits a minute"), Pro and up. The web's clip
// dub route does the work and refunds a dub that fails. Dubs in flight are
// polled; ready ones can be saved or shared from here and from the clip sheet.

import { ApiError, PLAN_LABEL, planAtLeast, type Clip, type ClipDub } from "@clipiro/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { BottomSheet, Button, OptionList, StatusBadge, useToast } from "@/components";
import { projects } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { colors, radius, text, type } from "@/theme";
import { useCreateContext } from "../create/queries";
import { PlanGate } from "../create/toolKit";
import { fileErrorMessage } from "./ClipSheet";
import { saveVideoToGallery, shareVideo } from "./clipFiles";

const DUB_POLL_MS = 10_000;
const inFlight = (d: ClipDub) => d.status === "dubbing" || d.status === "processing";

export const dubKeys = { list: (clipId: string) => ["clips", clipId, "dubs"] as const };

/** A clip's dubs, polled while one is in flight. */
export function useClipDubs(clipId: string | null) {
  return useQuery({
    queryKey: dubKeys.list(clipId ?? ""),
    queryFn: () => projects.dubs(clipId!),
    enabled: !!clipId,
    refetchInterval: (q) => (q.state.data?.dubs.some(inFlight) ? DUB_POLL_MS : false),
  });
}

export function DubSheet({ clip, visible, onClose }: { clip: Clip; visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  const ctx = useCreateContext();
  const dubs = useClipDubs(visible ? clip.id : null);
  const [lang, setLang] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const plan = ctx.data?.plan;
  const allowed = plan ? planAtLeast(plan, "pro") : true;
  const cost = dubs.data?.creditCost;
  const languages = dubs.data?.languages ?? [];
  const label = (code: string) => languages.find((l) => l.code === code)?.label ?? code;
  const busyLangs = new Set((dubs.data?.dubs ?? []).filter(inFlight).map((d) => d.targetLang));

  const start = async () => {
    if (!lang) return;
    setBusy(true);
    setError(undefined);
    try {
      const dub = await projects.dub(clip.id, lang);
      qc.setQueryData(dubKeys.list(clip.id), (d: typeof dubs.data) => (d ? { ...d, dubs: [dub, ...d.dubs] } : d));
      void qc.invalidateQueries({ queryKey: ["account"] });
      setLang(null);
      toast(`Dubbing into ${label(dub.targetLang)}. It takes a few minutes.`, "success");
    } catch (e) {
      setError(e instanceof ApiError && e.status === 402 ? e.message : apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Dub this clip">
      {!allowed && plan ? (
        <PlanGate name="Dubbing" minPlan="pro" />
      ) : (
        <ScrollView style={{ maxHeight: height * 0.7 }} contentContainerStyle={{ gap: 14, paddingBottom: 8 }}>
          <Text style={text.caption}>
            Your voice in another language, timed to the clip.{" "}
            {cost != null ? `${cost} AI credit${cost === 1 ? "" : "s"} for this clip (20 a minute)` : "20 AI credits a minute"}
            {ctx.data ? ` · you have ${ctx.data.aiCredits}.` : "."} Refunded if it fails.
          </Text>
          <DubList dubs={dubs.data?.dubs ?? []} label={label} />
          {dubs.isPending ? (
            <Text style={text.caption}>Loading languages…</Text>
          ) : dubs.isError ? (
            <Button label="Try again" variant="ghost" size="sm" icon="refresh" iconPosition="start" onPress={() => dubs.refetch()} />
          ) : (
            <OptionList
              accessibilityLabel="Language"
              value={lang}
              onChange={setLang}
              options={languages.map((l) => ({ value: l.code, label: l.label, disabled: busyLangs.has(l.code), detail: busyLangs.has(l.code) ? "Dubbing now" : undefined }))}
            />
          )}
          {error ? <Text style={type(13, "regular", { color: colors.error })}>{error}</Text> : null}
        </ScrollView>
      )}
      {allowed ? (
        <Button label={lang ? `Dub into ${label(lang)}` : "Pick a language"} fullWidth disabled={!lang || clip.status !== "ready"} loading={busy} onPress={() => void start()} />
      ) : (
        <Text style={text.caption}>Dubbing is on {PLAN_LABEL.pro} and up.</Text>
      )}
    </BottomSheet>
  );
}

/** Dubs of a clip: in flight, ready (save or share) or failed (refunded). */
export function DubList({ dubs, label }: { dubs: ClipDub[]; label: (code: string) => string }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  if (!dubs.length) return null;
  const act = async (id: string, fn: () => Promise<void>, done?: string) => {
    setBusy(id);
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
    <View style={styles.list} accessibilityLabel="Dubs">
      {dubs.map((d) => (
        <View key={d.id} style={styles.row}>
          <Text style={[type(14, "semibold"), { flex: 1 }]}>{label(d.targetLang)}</Text>
          {d.status === "ready" && d.videoUrl ? (
            <>
              <Button label="Save" icon="download" iconPosition="start" variant="ghost" size="sm" loading={busy === `${d.id}:save`} accessibilityLabel={`Save the ${label(d.targetLang)} dub`} onPress={() => void act(`${d.id}:save`, () => saveVideoToGallery(d.videoUrl!, `dub-${d.targetLang}.mp4`), "Saved to your gallery.")} />
              <Button label="Share" icon="social" iconPosition="start" variant="ghost" size="sm" loading={busy === `${d.id}:share`} accessibilityLabel={`Share the ${label(d.targetLang)} dub`} onPress={() => void act(`${d.id}:share`, () => shareVideo(d.videoUrl!, `dub-${d.targetLang}.mp4`, `${label(d.targetLang)} dub`))} />
            </>
          ) : (
            <StatusBadge label={d.status === "failed" ? "Failed · refunded" : "Dubbing"} tone={d.status === "failed" ? "error" : "info"} />
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4, padding: 8, borderRadius: radius.tile, backgroundColor: colors.surface1 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 6 },
});
