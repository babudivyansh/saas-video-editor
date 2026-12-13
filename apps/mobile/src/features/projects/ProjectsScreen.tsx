import { PROJECT_SORTS, draftProgress, type ProjectSort, type ProjectStatusFilter, type ProjectSummary } from "@clipiro/shared";
import { FlashList } from "@shopify/flash-list";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  BottomSheet,
  Button,
  ConfirmSheet,
  EmptyState,
  FillSvg,
  Header,
  Icon,
  IconButton,
  OptionList,
  ProgressBar,
  SkeletonCard,
  StatusBadge,
  StatusBarScrim,
  TextField,
  useToast,
  type StatusTone,
} from "@/components";
import { projects as projectsApi } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { imageSource } from "@/lib/images";
import { useDebounced } from "@/lib/useDebounced";
import { useScreenPadding } from "@/navigation/insets";
import { Deal, ListMotionProvider, MovingCell } from "@/motion/list";
import { Press } from "@/motion/pieces";
import { colors, derived, radius, text, type } from "@/theme";
import { mmss, whenEdited } from "./format";
import { ProjectChips } from "./ProjectChips";
import { projectKeys, useProjectList } from "./queries";
import { gridColumns, useFrameWidth } from "@/navigation/frame";

export const PROJECT_STATUS: Record<ProjectSummary["status"], { label: string; tone: StatusTone }> = {
  completed: { label: "Ready", tone: "success" },
  draft: { label: "Draft", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  rendering: { label: "Rendering", tone: "info" },
  failed: { label: "Failed", tone: "error" },
};

/** Where a project opens: drafts resume in the editor, the rest show their clips. */
export const projectHref = (p: ProjectSummary): Href =>
  p.kind === "editor" ? { pathname: "/editor", params: { projectId: p.id } } : { pathname: "/projects/[projectId]", params: { projectId: p.id } };

const meta = (p: ProjectSummary) =>
  `${p.kind === "autoclip" ? "AutoClip" : "Editor"} · ${p.kind === "autoclip" ? `${p.clipCount} clip${p.clipCount === 1 ? "" : "s"}` : "1 video"} · ${whenEdited(p.updatedAt)}`;

const refreshTint = { tintColor: colors.emeraldBright, colors: [colors.emeraldBright], progressBackgroundColor: colors.surface2 };

// design/screens/BN-Projects.html — the Projects tab root. Search and sort
// run on the server, so they cover every project, not just the loaded pages.
export function ProjectsScreen() {
  const pad = useScreenPadding();
  // 2 across on a phone, more on a tablet.
  const cols = gridColumns(useFrameWidth(), 2, 240);
  const toast = useToast();
  const qc = useQueryClient();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ProjectSort>("recent");
  const q = useDebounced(query.trim());
  // The Processing and Failed chips (PROJ-002) narrow this same list.
  const { show } = useLocalSearchParams<{ show?: string }>();
  const status: ProjectStatusFilter | undefined = show === "processing" || show === "failed" ? show : undefined;
  const list = useProjectList({ q, sort, status });
  const drafts = useProjectList({ drafts: true });
  const [sheet, setSheet] = useState<"sort" | "actions" | "rename" | "delete" | null>(null);
  const [target, setTarget] = useState<ProjectSummary | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const draft = drafts.items[0];
  const firstLoad = list.isPending && !list.data;

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([list.refetch(), drafts.refetch()]);
    setRefreshing(false);
  };
  const act = (p: ProjectSummary) => {
    setTarget(p);
    setNewTitle(p.title);
    setSheet("actions");
  };
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      // Out of the way first, so the cards can be seen moving.
      setSheet(null);
      await qc.invalidateQueries({ queryKey: projectKeys.all });
      toast(done, "success");
    } catch (e) {
      toast(apiErrorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <View style={styles.header}>
      <Header
        title="Projects"
        large
        actions={
          <>
            <IconButton
              icon={searching ? "close" : "search"}
              accessibilityLabel={searching ? "Close search" : "Search projects"}
              onPress={() => {
                setSearching((s) => !s);
                setQuery("");
              }}
            />
            <IconButton icon="star" accessibilityLabel="Clip collections" onPress={() => router.push("/projects/collections")} />
            <IconButton icon="folder" accessibilityLabel="Assets" onPress={() => router.push("/projects/assets")} />
          </>
        }
      />
      {searching ? <TextField label="Search projects" hideLabel leadingIcon="search" value={query} onChangeText={setQuery} placeholder="Search projects" autoFocus returnKeyType="search" /> : null}
      <ProjectChips value={status ?? "all"} />
      {draft && !q && !status && !firstLoad && !list.isError ? (
        <Press
          onPress={() => router.push(projectHref(draft))}
          accessibilityRole="button"
          accessibilityLabel={`Continue editing ${draft.title}, ${draftProgress(draft.draftSteps ?? [])}% done`}
          style={({ pressed }) => [styles.resume, pressed && { backgroundColor: colors.surface3 }]}
        >
          <View style={styles.resumeThumb}>
            <Image source={imageSource(draft.thumbnailUrl)} style={StyleSheet.absoluteFill} contentFit="cover" />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={type(12, "semibold", { color: colors.emeraldBright })}>Continue editing</Text>
            <Text style={type(16, "bold")} numberOfLines={2}>
              {draft.title}
            </Text>
            <Text style={type(12, "regular", { color: colors.fgMuted })}>
              Last edited {whenEdited(draft.updatedAt).toLowerCase()} · {mmss(draft.durationSec)}
            </Text>
            <ProgressBar value={draftProgress(draft.draftSteps ?? [])} height={5} label="Draft progress" />
          </View>
          <Icon name="chevronRight" size={18} color={colors.emeraldBright} />
        </Press>
      ) : null}
      {firstLoad ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonCard lines={2} />
        </>
      ) : list.isError && !list.data ? (
        <EmptyState tone="error" title="Couldn’t load your projects" body={apiErrorMessage(list.error)} action={{ label: "Try again", onPress: () => list.refetch() }} />
      ) : list.total === 0 && !q && status ? (
        <EmptyState
          icon={status === "failed" ? "check" : "clock"}
          title={status === "failed" ? "Nothing failed" : "Nothing processing"}
          body={status === "failed" ? "Runs that don’t finish show up here, with anything you paid refunded." : "Runs in progress show up here until their clips are ready."}
        />
      ) : list.total === 0 && !q ? (
        <EmptyState icon="projects" title="No projects yet" body="Turn a long video into clips, or start a fresh edit." action={{ label: "Start with AutoClip", onPress: () => router.push("/create/autoclip") }} />
      ) : (
        <View style={styles.listHead}>
          <Text style={text.label} accessibilityRole="header">
            {q ? `Results · ${list.total}` : `${status === "failed" ? "Failed" : status === "processing" ? "Processing" : "All projects"} · ${list.total}`}
          </Text>
          <Press onPress={() => setSheet("sort")} accessibilityRole="button" accessibilityLabel={`Sort: ${PROJECT_SORTS.find((s) => s.id === sort)?.label}`} style={styles.sortBtn}>
            <Text style={type(12, "regular", { color: colors.fgMuted })}>{PROJECT_SORTS.find((s) => s.id === sort)?.label}</Text>
            <Icon name="chevronDown" size={14} color={colors.fgMuted} />
          </Press>
        </View>
      )}
      {q && list.data && list.total === 0 ? <EmptyState icon="search" title={`No projects match “${q}”`} body="Try another name." /> : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ListMotionProvider ids={list.items.map((x) => x.id)}>
      <FlashList
        data={firstLoad || (list.isError && !list.data) ? [] : list.items}
        CellRendererComponent={MovingCell}
        keyExtractor={(p) => p.id}
        key={cols}
        numColumns={cols}
        renderItem={({ item, index }) => (
          <Deal i={index} style={styles.cell}>
            <ProjectCard p={item} onLongPress={() => act(item)} />
          </Deal>
        )}
        // The header grows and shrinks with the filter; keeping "your place" would scroll its chips away.
        maintainVisibleContentPosition={{ disabled: true }}
        ListHeaderComponent={header}
        ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={colors.emeraldBright} style={{ marginVertical: 16 }} /> : null}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.6}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ ...pad, paddingHorizontal: 11 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} {...refreshTint} />}
      />
      </ListMotionProvider>
      <StatusBarScrim />

      <BottomSheet visible={sheet === "sort"} onClose={() => setSheet(null)} title="Sort by">
        <OptionList
          accessibilityLabel="Sort by"
          value={sort}
          options={PROJECT_SORTS.map((s) => ({ value: s.id, label: s.label }))}
          onChange={(v) => {
            setSort(v);
            setSheet(null);
          }}
        />
      </BottomSheet>
      <BottomSheet visible={sheet === "actions"} onClose={() => setSheet(null)} title={target?.title}>
        <View style={{ gap: 8 }}>
          <Button label="Open" variant="secondary" size="sm" fullWidth onPress={() => (setSheet(null), target && router.push(projectHref(target)))} />
          <Button label="Rename" icon="pencil" iconPosition="start" variant="secondary" size="sm" fullWidth onPress={() => setSheet("rename")} />
          {target?.kind === "editor" ? (
            <Button
              label="Duplicate"
              icon="plus"
              iconPosition="start"
              variant="secondary"
              size="sm"
              fullWidth
              loading={busy}
              onPress={() => run(() => projectsApi.duplicate(target.id), "Duplicated. The copy is at the top of your projects.")}
            />
          ) : null}
          <Button label="Delete" icon="trash" iconPosition="start" variant="danger" size="sm" fullWidth onPress={() => setSheet("delete")} />
        </View>
      </BottomSheet>
      <BottomSheet visible={sheet === "rename"} onClose={() => setSheet(null)} title="Rename project">
        <TextField label="Name" value={newTitle} onChangeText={setNewTitle} autoFocus maxLength={200} returnKeyType="done" />
        <Button
          label="Save"
          variant="secondary"
          size="sm"
          fullWidth
          loading={busy}
          onPress={() => target && run(() => projectsApi.rename(target.id, { title: newTitle }), "Project renamed.")}
        />
      </BottomSheet>
      <ConfirmSheet
        visible={sheet === "delete"}
        title="Delete project?"
        body={`“${target?.title}” and its clips will be deleted. This can't be undone.`}
        confirmLabel="Delete project"
        busy={busy}
        onClose={() => setSheet(null)}
        onConfirm={() => target && run(() => projectsApi.remove(target.id), "Project deleted.")}
      />
    </View>
  );
}

function ProjectCard({ p, onLongPress }: { p: ProjectSummary; onLongPress: () => void }) {
  const status = PROJECT_STATUS[p.status];
  return (
    <Press
      onPress={() => router.push(projectHref(p))}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`${p.title}. ${status.label}. ${meta(p)}`}
      accessibilityHint="Long-press for more actions"
      accessibilityActions={[{ name: "longpress", label: "More actions" }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === "longpress" && onLongPress()}
      style={styles.card}
    >
      <View style={styles.cardThumb}>
        <Image source={imageSource(p.thumbnailUrl)} style={StyleSheet.absoluteFill} contentFit="cover" />
        <FillSvg>
          <Defs>
            <LinearGradient id={`pc-${p.id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0.55" stopColor={colors.bg} stopOpacity={0} />
              <Stop offset="1" stopColor={colors.bg} stopOpacity={0.8} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#pc-${p.id})`} />
        </FillSvg>
        <View style={styles.badgeTL}>
          <StatusBadge label={status.label} tone={status.tone} />
        </View>
        <Text style={styles.aspect}>{p.aspect}</Text>
      </View>
      <View style={{ gap: 2 }}>
        <Text style={type(13, "semibold", { lineHeight: 1.3 })} numberOfLines={2}>
          {p.title}
        </Text>
        <Text style={type(11, "regular", { color: colors.fgMuted })} numberOfLines={2}>
          {meta(p)}
        </Text>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 5, gap: 14, paddingBottom: 14 },
  cell: { flex: 1, paddingHorizontal: 5, paddingBottom: 14 },
  resume: { flexDirection: "row", alignItems: "center", gap: 14, padding: 12, borderRadius: radius.card, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.tintBorder },
  resumeThumb: { width: 70, height: 110, borderRadius: 14, overflow: "hidden", backgroundColor: colors.surface3 },
  listHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sortBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingLeft: 12 },
  card: { gap: 8 },
  cardThumb: { height: 150, borderRadius: radius.tile, overflow: "hidden", borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface3 },
  // Dark backing so the tinted badge stays readable on bright photos.
  badgeTL: { position: "absolute", left: 8, top: 8, borderRadius: radius.pill, backgroundColor: derived.overlay },
  aspect: { position: "absolute", right: 8, bottom: 8, ...type(11, "regular", { mono: true }), backgroundColor: derived.overlay, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
});
