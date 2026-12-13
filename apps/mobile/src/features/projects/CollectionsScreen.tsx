import { ApiError, COLLECTION_NAME_MAX, type ClipCollection } from "@clipiro/shared";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { BottomSheet, Button, ConfirmSheet, EmptyState, Header, Icon, IconButton, ListGroup, ListRow, SkeletonCard, StatusBarScrim, TextField, useToast } from "@/components";
import { projects } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { useScreenPadding } from "@/navigation/insets";
import { Enter } from "@/motion/pieces";
import { colors, text } from "@/theme";
import { ClipSheet } from "./ClipSheet";
import { ClipGrid } from "./ProjectScreen";
import { projectKeys, useCollection, useCollections } from "./queries";

// Clip collections (PROJ-006): named sets of clips from any project, the same
// ones the web's Projects page has. Clips are added from a clip's sheet.

const count = (n: number) => `${n} clip${n === 1 ? "" : "s"}`;
const back = (to: "/projects" | "/projects/collections") => (router.canGoBack() ? router.back() : router.replace(to));

/** Name a new collection, or rename one. */
function NameSheet({ visible, title, initial, onClose, onSave }: { visible: boolean; title: string; initial: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const value = name ?? initial;
  const close = () => {
    setName(null);
    setError(undefined);
    onClose();
  };
  const save = async () => {
    setBusy(true);
    try {
      await onSave(value);
      close();
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet visible={visible} onClose={close} title={title}>
      <TextField label="Name" value={value} onChangeText={(t) => (setName(t), setError(undefined))} autoFocus maxLength={COLLECTION_NAME_MAX} returnKeyType="done" error={error} />
      <Button label="Save" variant="secondary" size="sm" fullWidth loading={busy} disabled={!value.trim()} onPress={() => void save()} />
    </BottomSheet>
  );
}

export function CollectionsScreen() {
  const pad = useScreenPadding();
  const qc = useQueryClient();
  const list = useCollections();
  const [creating, setCreating] = useState(false);
  const items: ClipCollection[] = list.data?.collections ?? [];
  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.content, pad]}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.emeraldBright} colors={[colors.emeraldBright]} progressBackgroundColor={colors.surface2} />}
      >
        <Header title="Collections" onBack={() => back("/projects")} actions={<IconButton icon="plus" accessibilityLabel="New collection" onPress={() => setCreating(true)} />} />
        {list.isPending ? (
          <SkeletonCard lines={3} />
        ) : list.isError ? (
          <EmptyState tone="error" title="Couldn’t load your collections" body={apiErrorMessage(list.error)} action={{ label: "Try again", onPress: () => void list.refetch() }} />
        ) : items.length === 0 ? (
          <EmptyState icon="star" title="No collections yet" body="Group your best clips from any project. Open a clip and tap Collect, or name a collection first." action={{ label: "New collection", onPress: () => setCreating(true) }} />
        ) : (
          <Enter>
          <ListGroup>
            {items.map((c, i) => (
              <ListRow
                key={c.id}
                first={i === 0}
                title={c.name}
                subtitle={count(c.clipCount)}
                leading={<Icon name="folder" size={20} color={colors.emeraldBright} />}
                onPress={() => router.push({ pathname: "/projects/collections/[id]", params: { id: c.id } })}
              />
            ))}
          </ListGroup>
          </Enter>
        )}
      </ScrollView>
      <StatusBarScrim />
      <NameSheet
        visible={creating}
        title="New collection"
        initial=""
        onClose={() => setCreating(false)}
        onSave={async (name) => {
          await projects.createCollection(name);
          await qc.invalidateQueries({ queryKey: projectKeys.collections });
        }}
      />
    </View>
  );
}

export function CollectionScreen() {
  const pad = useScreenPadding();
  const toast = useToast();
  const qc = useQueryClient();
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const q = useCollection(id);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"menu" | "rename" | "delete" | "remove" | null>(null);
  const [busy, setBusy] = useState(false);
  const c = q.data;
  const clip = c?.clips.find((x) => x.id === openId) ?? null;

  const remove = async () => {
    setBusy(true);
    try {
      await projects.removeCollection(id);
      setSheet(null);
      back("/projects/collections");
      void qc.invalidateQueries({ queryKey: projectKeys.collections, exact: true });
      toast("Collection deleted.", "success");
    } catch (e) {
      toast(apiErrorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const takeOut = async (clipId: string) => {
    try {
      await projects.removeFromCollection(id, [clipId]);
      await qc.invalidateQueries({ queryKey: projectKeys.collections });
      toast("Taken out of the collection.", "success");
    } catch (e) {
      toast(apiErrorMessage(e), "error");
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, pad]}>
        <Header
          title={c?.name ?? "Collection"}
          subtitle={c ? count(c.clips.length) : undefined}
          onBack={() => back("/projects/collections")}
          actions={c ? <IconButton icon="more" accessibilityLabel="Collection options" onPress={() => setSheet("menu")} /> : null}
        />
        {q.isPending ? (
          <SkeletonCard lines={4} />
        ) : q.isError ? (
          q.error instanceof ApiError && q.error.status === 404 ? (
            <EmptyState icon="folder" title="Collection not found" body="It may have been deleted." action={{ label: "All collections", onPress: () => router.replace("/projects/collections") }} />
          ) : (
            <EmptyState tone="error" title="Couldn’t load this collection" body={apiErrorMessage(q.error)} action={{ label: "Try again", onPress: () => void q.refetch() }} />
          )
        ) : q.data.clips.length === 0 ? (
          <EmptyState icon="star" title="No clips in here yet" body="Open a clip in any project and tap Collect." action={{ label: "Go to Projects", onPress: () => router.dismissTo("/projects") }} />
        ) : (
          <ClipGrid clips={q.data.clips} onOpen={(x) => setOpenId(x.id)} empty="" />
        )}
      </ScrollView>
      <StatusBarScrim />
      <ClipSheet clip={clip} onClose={() => setOpenId(null)} />
      <BottomSheet visible={sheet === "menu"} onClose={() => setSheet(null)} title={c?.name}>
        <View style={{ gap: 8 }}>
          <Button label="Rename" icon="pencil" iconPosition="start" variant="secondary" size="sm" fullWidth onPress={() => setSheet("rename")} />
          {c?.clips.length ? <Button label="Take clips out" icon="minus" iconPosition="start" variant="secondary" size="sm" fullWidth onPress={() => setSheet("remove")} /> : null}
          <Button label="Delete collection" icon="trash" iconPosition="start" variant="danger" size="sm" fullWidth onPress={() => setSheet("delete")} />
        </View>
      </BottomSheet>
      <BottomSheet visible={sheet === "remove"} onClose={() => setSheet(null)} title="Take clips out" scroll>
        <Text style={text.caption}>They stay in their projects.</Text>
        <ListGroup>
          {(c?.clips ?? []).map((x, i) => (
            <ListRow key={x.id} first={i === 0} title={x.title} accessibilityLabel={`Take out ${x.title}`} trailing={<Icon name="close" size={18} color={colors.fgMuted} />} onPress={() => void takeOut(x.id)} />
          ))}
        </ListGroup>
      </BottomSheet>
      <NameSheet
        visible={sheet === "rename"}
        title="Rename collection"
        initial={c?.name ?? ""}
        onClose={() => setSheet(null)}
        onSave={async (name) => {
          await projects.renameCollection(id, name);
          await qc.invalidateQueries({ queryKey: projectKeys.collections });
        }}
      />
      <ConfirmSheet
        visible={sheet === "delete"}
        title="Delete this collection?"
        body="Only the collection goes. Its clips stay in their projects."
        confirmLabel="Delete collection"
        busy={busy}
        onClose={() => setSheet(null)}
        onConfirm={() => void remove()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 16, gap: 14 },
});
