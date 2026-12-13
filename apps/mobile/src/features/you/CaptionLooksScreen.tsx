// My caption looks (CAP-005): saved caption looks, the same ones as the web's
// Caption Studio "My templates" (synced through /caption-looks): a library
// template plus font, case, size, colours, outline, words on screen,
// position and motion. The plan keeps a set number. In the app's editor a
// look sets the captions' template and accent (Captions panel → My looks);
// the rest of the look is a Caption Studio setting on clipiro.com.

import { ApiError, CAPTION_STYLE_FONTS, CAPTION_TEMPLATE_CATALOG, type CaptionStyleOverride } from "@clipiro/shared";
import { CAPTION_MOTIONS } from "@clipiro/shared/caption-templates";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Arrive } from "@/motion/page";
import { Press } from "@/motion/pieces";
import { BottomSheet, Button, ConfirmSheet, EmptyState, FilterPills, ListRow, SkeletonCard, StatusBadge, Stepper, TextField, Toggle, useToast } from "@/components";
import { captionLooks } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { colors, radius, text, type } from "@/theme";
import { CaptionSheet } from "../create/AutoClipSheets";
import { useCreateContext } from "../create/queries";
import { Label, Page } from "./bits";

export const captionLookKeys = { all: ["caption-looks"] as const };
export const useCaptionLooks = () => useQuery({ queryKey: captionLookKeys.all, queryFn: captionLooks.list, staleTime: 5 * 60 * 1000 });

const SWATCHES = ["#FFFFFF", "#FFD60A", "#20D68A", "#4EA8FF", "#FF5C8A", "#FF6B2C", "#B57BFF", "#000000"];
const CASES = [{ value: "none", label: "As spoken" }, { value: "upper", label: "UPPER" }, { value: "lower", label: "lower" }] as const;
const PLACES = [{ value: "20", label: "Top" }, { value: "50", label: "Middle" }, { value: "78", label: "Bottom" }] as const;
const templateName = (id: string) => CAPTION_TEMPLATE_CATALOG.find((t) => t.id === id)?.name ?? id;

type Draft = { id: string | null; name: string; baseTemplateId: string; style: CaptionStyleOverride; isDefault: boolean };
const blank = (): Draft => ({ id: null, name: "", baseTemplateId: "clean", style: {}, isDefault: false });

export function CaptionLooksScreen() {
  const looks = useCaptionLooks();
  const [draft, setDraft] = useState<Draft | null>(null);
  const items = looks.data?.looks ?? [];
  const full = !!looks.data && items.length >= looks.data.limit;
  return (
    <Page title="My caption looks">
      {looks.isPending ? (
        <SkeletonCard lines={3} />
      ) : looks.isError ? (
        <EmptyState tone="error" title="Couldn’t load your looks" body={apiErrorMessage(looks.error)} action={{ label: "Try again", onPress: () => looks.refetch() }} />
      ) : (
        <>
          <Arrive><Text style={text.caption}>
            Your saved caption styles, the same as Caption Studio’s “My templates” on clipiro.com. Your plan keeps {looks.data.limit}.
          </Text></Arrive>
          {items.length ? (
            <Arrive style={styles.list}>
              {items.map((l) => (
                <ListRow
                  key={l.id}
                  title={l.name}
                  subtitle={templateName(l.baseTemplateId)}
                  leading={<View style={[styles.dot, { backgroundColor: l.style.accent ?? l.style.base ?? colors.emeraldBright }]} />}
                  trailing={l.isDefault ? <StatusBadge label="Default" tone="success" dot={false} /> : undefined}
                  onPress={() => setDraft({ id: l.id, name: l.name, baseTemplateId: l.baseTemplateId, style: l.style, isDefault: l.isDefault })}
                />
              ))}
            </Arrive>
          ) : (
            <EmptyState icon="captions" title="No looks yet" body="Save a caption style once and use it again on the web and in the editor." />
          )}
          <Arrive><Button label={full ? `Your plan keeps ${looks.data.limit}` : "New look"} icon="plus" iconPosition="start" variant="secondary" disabled={full} onPress={() => setDraft(blank())} /></Arrive>
        </>
      )}
      {draft ? <LookSheet key={draft.id ?? "new"} draft={draft} onClose={() => setDraft(null)} /> : null}
    </Page>
  );
}

function LookSheet({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const ctx = useCreateContext();
  const { height } = useWindowDimensions();
  const [cur, setD] = useState<Draft>(draft);
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = (patch: Partial<CaptionStyleOverride>) => setD({ ...cur, style: { ...cur.style, ...patch } });

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const body = { name: cur.name, baseTemplateId: cur.baseTemplateId, style: cur.style, isDefault: cur.isDefault };
      if (cur.id) await captionLooks.update(cur.id, body);
      else await captionLooks.create(body);
      await qc.invalidateQueries({ queryKey: captionLookKeys.all });
      toast(cur.id ? "Look saved." : "Look added.", "success");
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await captionLooks.remove(cur.id!);
      await qc.invalidateQueries({ queryKey: captionLookKeys.all });
      toast("Look deleted.", "success");
      setDeleting(false);
      onClose();
    } catch (e) {
      toast(apiErrorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <BottomSheet visible={!picking && !deleting} onClose={onClose} title={cur.id ? "Edit look" : "New look"}>
        <ScrollView style={{ maxHeight: height * 0.7 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
          <TextField label="Name" value={cur.name} onChangeText={(name) => setD({ ...cur, name })} maxLength={60} placeholder="e.g. Podcast yellow" error={error} />
          <Press onPress={() => setPicking(true)} accessibilityRole="button" accessibilityLabel={`Template: ${templateName(cur.baseTemplateId)}. Change`} style={styles.pick}>
            <Text style={[type(14, "medium"), { flex: 1 }]}>Template</Text>
            <Text style={type(14, "semibold", { color: colors.emeraldBright })}>{templateName(cur.baseTemplateId)}</Text>
          </Press>
          <Label>Font</Label>
          <FilterPills accessibilityLabel="Font" value={cur.style.font ?? ""} onChange={(font) => set({ font: font || undefined })} options={[{ value: "", label: "Template’s" }, ...CAPTION_STYLE_FONTS.map((f) => ({ value: f, label: f }))]} />
          <Label>Case</Label>
          <FilterPills accessibilityLabel="Case" value={cur.style.case ?? "none"} onChange={(c) => set({ case: c })} options={CASES} />
          <Row label="Size">
            <Stepper value={Math.round((cur.style.size ?? 1) * 10)} min={5} max={20} onChange={(v) => set({ size: v / 10 })} format={(v) => `${(v / 10).toFixed(1)}×`} label="Size" />
          </Row>
          <Row label="Words on screen">
            <Stepper value={cur.style.words ?? 3} min={1} max={8} onChange={(words) => set({ words })} label="Words on screen" />
          </Row>
          <Label>Text colour</Label>
          <Swatches value={cur.style.base} onChange={(base) => set({ base })} label="Text colour" />
          <Label>Highlight colour</Label>
          <Swatches value={cur.style.accent} onChange={(accent) => set({ accent })} label="Highlight colour" />
          <Row label="Outline">
            <Toggle value={cur.style.outline !== null} onValueChange={(v) => set({ outline: v ? undefined : null })} accessibilityLabel="Outline" />
          </Row>
          <Label>Position</Label>
          <FilterPills accessibilityLabel="Position" value={String(cur.style.positionY ?? 78)} onChange={(p) => set({ positionY: Number(p) })} options={PLACES} />
          <Label>Motion</Label>
          <FilterPills accessibilityLabel="Motion" value={cur.style.motion ?? ""} onChange={(m) => set({ motion: (m || undefined) as CaptionStyleOverride["motion"] })} options={[{ value: "", label: "Template’s" }, ...CAPTION_MOTIONS.map((m) => ({ value: m, label: m }))]} />
          <Row label="Default for new Caption Studio projects">
            <Toggle value={cur.isDefault} onValueChange={(isDefault) => setD({ ...cur, isDefault })} accessibilityLabel="Default look" />
          </Row>
        </ScrollView>
        <Button label="Save look" fullWidth loading={busy} disabled={!cur.name.trim()} onPress={() => void save()} />
        {cur.id ? <Button label="Delete look" variant="danger" size="sm" fullWidth onPress={() => setDeleting(true)} /> : null}
      </BottomSheet>
      <CaptionSheet visible={picking} value={cur.baseTemplateId} plan={ctx.data?.plan ?? "free"} onClose={() => setPicking(false)} onChange={(id) => (id && setD({ ...cur, baseTemplateId: id }), setPicking(false))} />
      <ConfirmSheet visible={deleting} title="Delete this look?" body={`“${cur.name}” goes from the app and from Caption Studio on the web.`} confirmLabel="Delete look" busy={busy} onClose={() => setDeleting(false)} onConfirm={() => void remove()} />
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={[type(14, "medium"), { flex: 1 }]}>{label}</Text>
      {children}
    </View>
  );
}

function Swatches({ value, onChange, label }: { value: string | undefined; onChange: (v: string | undefined) => void; label: string }) {
  return (
    <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Press onPress={() => onChange(undefined)} accessibilityRole="radio" aria-checked={value === undefined} accessibilityLabel={`${label}: the template’s own`} style={[styles.swatch, styles.auto, value === undefined && styles.on]}>
        <Text style={type(10, "bold", { color: colors.fgMuted })}>Auto</Text>
      </Press>
      {SWATCHES.map((c) => (
        <Press key={c} onPress={() => onChange(c)} accessibilityRole="radio" aria-checked={value?.toUpperCase() === c} accessibilityLabel={`${label} ${c}`} style={[styles.swatch, { backgroundColor: c }, value?.toUpperCase() === c && styles.on]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.tile, backgroundColor: colors.surface1, overflow: "hidden" },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.line },
  pick: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: 12, borderRadius: radius.field, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.lineStrong },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  auto: { backgroundColor: colors.surface2 },
  on: { borderWidth: 3, borderColor: colors.emeraldBright },
});
