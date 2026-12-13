// screen: BN-AutoEdit (step 1) + BN-AutoEditStyle (step 2), TOOL-T4
//
// One raw take → a finished, captioned edit, made by the web's Auto Edit.
// Differences from the design, on purpose (the server decides them):
// - one video per edit, up to 3 minutes (1 on Free); the design's multi-clip
//   pick would need the web to join takes, which it doesn't;
// - no length (30/60/90 s) or ratio list: the edit keeps the take's best parts
//   at its own length, and the format is Short (9:16) or long-form (16:9);
// - the template list is the web's (Velocity, Whip Reset …), not the
//   design's placeholder names.
// Until Auto Edit launches on the web, only admins can start one; everyone else
// sees "Coming soon" here.

import { ApiError, AUTO_EDIT_APP_LAYERS, AUTO_EDIT_PACES, PLAN_LABEL, autoEditMinutes, maxFileBytes, planAtLeast } from "@clipiro/shared";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Arrive } from "@/motion/page";
import { EmptyState, FilterPills, Header, OptionList, SegmentedControl, SkeletonCard, Toggle, useToast } from "@/components";
import { autoEdit } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { newKey } from "@/lib/startJob";
import { colors, radius, text, type } from "@/theme";
import { useCreateContext } from "../create/queries";
import { ActionBar, FileCard, Working, useFileInput } from "../create/toolKit";

const LAYER_LABEL: Record<(typeof AUTO_EDIT_APP_LAYERS)[number], string> = {
  captions: "Captions",
  music: "Music, ducked under speech",
  broll: "B-roll",
  graphics: "Motion graphics",
  sfx: "Sound effects",
  colour: "Colour correction",
};
const PACE_LABEL = { calm: "Calm", balanced: "Balanced", fast: "Fast" } as const;

export const autoEditKeys = { info: ["auto-edit", "info"] as const };

export function AutoEditScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const ctx = useCreateContext();
  const info = useQuery({ queryKey: autoEditKeys.info, queryFn: autoEdit.info, staleTime: 10 * 60 * 1000 });
  const plan = ctx.data?.plan ?? "free";
  const maxSec = info.data ? (planAtLeast(plan, "creator") ? info.data.maxSec : info.data.freeMaxSec) : 180;
  const spec = { name: "Auto Edit", accepts: ["video"] as const, maxBytes: maxFileBytes(plan), maxSec };
  const input = useFileInput(spec);
  const [step, setStep] = useState<1 | 2>(1);
  const [templateId, setTemplateId] = useState<string>("auto");
  const [pace, setPace] = useState<(typeof AUTO_EDIT_PACES)[number]>("balanced");
  const [format, setFormat] = useState<"short" | "long">("short");
  const [layers, setLayers] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState("");
  const [starting, setStarting] = useState(false);
  const [key] = useState(newKey);

  const back = () => (step === 2 ? setStep(1) : router.canGoBack() ? router.back() : router.replace("/create"));
  const sec = input.source?.durationSec ?? 0;
  const minutes = sec ? autoEditMinutes(sec) : null;
  const credits = info.data?.credits ?? 5;
  const cost = minutes ? `${minutes} Clip Minute${minutes === 1 ? "" : "s"} + ${credits} credits` : `Clip Minutes + ${credits} credits`;

  const make = async () => {
    setStarting(true);
    try {
      const assetId = await input.assetId();
      const { projectId } = await autoEdit.start({ assetId, templateId, pace, format, layers, instructions: notes, idempotencyKey: key });
      router.replace(`/create/auto-edit/${projectId}`);
    } catch (e) {
      toast(e instanceof ApiError && e.status === 402 ? e.message : apiErrorMessage(e), "error");
    } finally {
      setStarting(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Header title="Auto Edit" subtitle={info.data?.live ? `Step ${step} of 2 · ${step === 1 ? "Pick your footage" : "Style"}` : undefined} onBack={back} />
      </View>
      {info.isPending ? (
        <View style={styles.body}>
          <SkeletonCard lines={4} />
        </View>
      ) : info.isError ? (
        <EmptyState tone="error" title="Couldn’t load Auto Edit" body={apiErrorMessage(info.error)} action={{ label: "Try again", onPress: () => info.refetch() }} />
      ) : !info.data.live ? (
        <EmptyState icon="magic" title="Auto Edit is coming soon" body="Drop in a raw take and get a finished, captioned edit. We’ll let you know when it’s ready." action={{ label: "Back to Create", onPress: () => router.replace("/create") }} />
      ) : step === 1 ? (
        <>
          <ScrollView contentContainerStyle={styles.body}>
            <Arrive><Text style={text.caption}>
              Choose one raw take, up to {Math.round(maxSec / 60)} minute{maxSec >= 120 ? "s" : ""}{plan === "free" ? ` on ${PLAN_LABEL.free}` : ""}. Auto Edit cuts the best parts, adds captions, music and motion, and gives you one finished video.
            </Text></Arrive>
            <FileCard input={input} spec={spec} />
          </ScrollView>
          <ActionBar cost={cost} label="Next: style" onPress={() => setStep(2)} disabled={!input.source} />
        </>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Arrive><Text style={text.label}>Template</Text></Arrive>
            <OptionList
              accessibilityLabel="Template"
              value={templateId}
              onChange={setTemplateId}
              options={[{ value: "auto", label: "Let the AI pick", detail: "It listens first, then picks the style" }, ...info.data.templates.map((t) => ({ value: t.id, label: t.label, detail: t.extraCredits ? `${t.description} (+${t.extraCredits} credits)` : t.description }))]}
            />
            <Arrive><Text style={text.label}>Format</Text></Arrive>
            <SegmentedControl accessibilityLabel="Format" value={format} onChange={setFormat} options={[{ value: "short", label: "Short · 9:16" }, { value: "long", label: "Long · 16:9" }]} />
            <Arrive><Text style={text.label}>Pace</Text></Arrive>
            <FilterPills accessibilityLabel="Pace" value={pace} onChange={setPace} options={AUTO_EDIT_PACES.map((p) => ({ value: p, label: PACE_LABEL[p] }))} />
            <Arrive style={styles.group}>
              {AUTO_EDIT_APP_LAYERS.map((l) => (
                <View key={l} style={styles.toggleRow}>
                  <Text style={[type(14, "medium"), { flex: 1 }]}>{LAYER_LABEL[l]}</Text>
                  <Toggle value={layers[l] ?? true} onValueChange={(v) => setLayers((x) => ({ ...x, [l]: v }))} accessibilityLabel={LAYER_LABEL[l]} />
                </View>
              ))}
            </Arrive>
            <Arrive><Text style={text.label}>Notes for the edit</Text></Arrive>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Start with the summit shot. Keep it energetic."
              placeholderTextColor={colors.fgSubtle}
              accessibilityLabel="Notes for the edit"
              multiline
              maxLength={500}
              style={styles.notes}
            />
            <Arrive><Text style={text.caption}>Refunded if it fails. The edit opens in the editor when it’s done, so you can change anything.</Text></Arrive>
            {input.uploading != null ? <Working progress={Math.round(input.uploading * 100)} label="Uploading to Assets…" /> : null}
          </ScrollView>
          <ActionBar cost={cost} label="Make my video" onPress={() => void make()} loading={starting} disabled={!input.source} />
        </>
      )}
      {input.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 16, paddingTop: 12 },
  body: { padding: 16, gap: 12, paddingBottom: 140 },
  group: { gap: 2, padding: 8, borderRadius: radius.tile, backgroundColor: colors.surface1 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 6 },
  notes: { ...type(15, "regular"), minHeight: 96, padding: 12, borderRadius: radius.field, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface1, color: colors.fg, textAlignVertical: "top" },
});
