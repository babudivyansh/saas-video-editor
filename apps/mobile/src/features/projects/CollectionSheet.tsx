import { COLLECTION_NAME_MAX } from "@clipiro/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { BottomSheet, Button, ListGroup, ListRow, TextField, useToast } from "@/components";
import { projects } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { colors, type } from "@/theme";
import { projectKeys, useCollections } from "./queries";

/** Puts clips into one of the person's collections, or a new one (PROJ-006). */
export function CollectionSheet({ clipIds, visible, onClose }: { clipIds: string[]; visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const list = useCollections(visible);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (pick: () => Promise<{ id: string; name: string }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const c = await pick();
      await projects.addToCollection(c.id, clipIds);
      void qc.invalidateQueries({ queryKey: projectKeys.collections });
      toast(`Added to “${c.name}”.`, "success");
      setName("");
      onClose();
    } catch (e) {
      toast(apiErrorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const items = list.data?.collections ?? [];
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Add to a collection" scroll>
      {list.isPending ? (
        <ActivityIndicator color={colors.emeraldBright} style={{ marginVertical: 16 }} />
      ) : list.isError ? (
        <Text style={type(13, "regular", { color: colors.error })}>{apiErrorMessage(list.error)}</Text>
      ) : items.length ? (
        <ListGroup>
          {items.map((c, i) => (
            <ListRow key={c.id} first={i === 0} title={c.name} subtitle={`${c.clipCount} clip${c.clipCount === 1 ? "" : "s"}`} onPress={() => void add(async () => c)} />
          ))}
        </ListGroup>
      ) : (
        <Text style={type(13, "regular", { color: colors.fgMuted })}>Group your best clips from any project. Name your first collection.</Text>
      )}
      <View style={styles.create}>
        <TextField label="New collection" value={name} onChangeText={setName} maxLength={COLLECTION_NAME_MAX} returnKeyType="done" placeholder="Name it" />
        <Button label="Create and add" variant="secondary" size="sm" fullWidth loading={busy} disabled={!name.trim()} onPress={() => void add(() => projects.createCollection(name))} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ create: { gap: 10 } });
