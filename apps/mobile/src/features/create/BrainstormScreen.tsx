// screen: BN-Brainstormer (TOOL-T3)
//
// Five short-video ideas for a topic, from the web's Brainstormer. Free,
// within its daily fair-use cap (the server says when it's used up). Each idea
// can be copied, or taken into the Composer as the post's caption.
// Differences from the design, on purpose: 5 ideas a run (the server's
// number), and no score or separate hook line (the server doesn't make them).

import { ApiError, BRAINSTORM_TONES, type BrainstormIdea } from "@clipiro/shared";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Arrive } from "@/motion/page";
import { Button, Chip, FilterPills, Header, TextField, useToast } from "@/components";
import { createTools } from "@/lib/api";
import { track } from "@/lib/analytics";
import { apiErrorMessage } from "@/lib/errors";
import { colors, radius, text, type } from "@/theme";
import { useComposerSeed } from "../social/queries";
import { ActionBar } from "./toolKit";

const FORMATS = [
  { value: "YouTube Shorts", label: "YouTube Shorts" },
  { value: "Instagram Reels", label: "Reels" },
  { value: "Long video", label: "Long video" },
] as const;

export function BrainstormScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("");
  const [format, setFormat] = useState<(typeof FORMATS)[number]["value"]>("YouTube Shorts");
  const [tone, setTone] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<BrainstormIdea[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const r = await createTools.brainstorm({ topic, videoType: format, ...(tone ? { tone } : {}), ...(audience.trim() ? { targetAudience: audience } : {}) });
      setIdeas(r.ideas);
      track("tool_run.brainstorm");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const asText = (i: BrainstormIdea) => `${i.title}\n\n${i.description}`;
  const copy = async (i: BrainstormIdea) => {
    await Clipboard.setStringAsync(asText(i));
    toast("Copied.", "success");
  };
  const compose = (i: BrainstormIdea) => {
    useComposerSeed.getState().seed({ caption: asText(i) });
    router.push("/composer");
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Header title="AI Brainstormer" subtitle="Free, within a daily limit" onBack={() => (router.canGoBack() ? router.back() : router.replace("/create"))} />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <TextField label="Topic" value={topic} onChangeText={(t) => (setTopic(t), setError(undefined))} placeholder="Fitness for busy office workers in India" maxLength={200} error={error} />
        <FilterPills accessibilityLabel="Format" value={format} onChange={setFormat} options={FORMATS} />
        <TextField label="Audience (optional)" value={audience} onChangeText={setAudience} placeholder="e.g. first-time founders" maxLength={200} />
        <Arrive style={styles.chips} accessibilityLabel="Tone">
          {BRAINSTORM_TONES.map((t) => (
            <Chip key={t} label={t} selected={tone === t} onPress={() => setTone(tone === t ? null : t)} />
          ))}
        </Arrive>
        {ideas.map((i, n) => (
          <Arrive key={`${n}-${i.title}`} style={styles.idea}>
            <Text style={type(15, "semibold")}>{i.title}</Text>
            <Text style={type(13, "regular", { color: colors.fgMuted, lineHeight: 1.45 })}>{i.description}</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button label="Copy" icon="file" iconPosition="start" variant="ghost" size="sm" accessibilityLabel={`Copy “${i.title}”`} onPress={() => void copy(i)} />
              <Button label="Use in Composer" icon="send" iconPosition="start" variant="secondary" size="sm" accessibilityLabel={`Use “${i.title}” in the Composer`} onPress={() => compose(i)} />
            </View>
          </Arrive>
        ))}
        {!ideas.length ? <Arrive><Text style={text.caption}>Five ideas a run, each with its angle. Take any of them straight into a post.</Text></Arrive> : null}
      </ScrollView>
      <ActionBar cost="Free" label={ideas.length ? "New ideas" : "Get ideas"} onPress={() => void run()} loading={busy} disabled={!topic.trim()} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 16, paddingTop: 12 },
  body: { padding: 16, gap: 12, paddingBottom: 140 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  idea: { gap: 8, padding: 14, borderRadius: radius.tile, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
});
