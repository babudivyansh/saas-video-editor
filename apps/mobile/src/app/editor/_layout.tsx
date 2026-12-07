import { useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect } from "react";
import { discardIfEmpty } from "@/features/editor/open";
import { useEditor } from "@/features/editor/store";
import { colors } from "@/theme";

// The editor is a full-screen modal (root layout). Panels are the editor in
// "panel mode" (design/screens/BN-Ed*.html): each is its own screen so Back
// returns to the timeline, shown without a transition so switching panels
// reads as one screen changing. Export is a modal of its own.
export default function EditorLayout() {
  const queryClient = useQueryClient();

  // Leaving the editor by any route (the back arrow, Android Back, a deep
  // link) unmounts this layout: drop a blank edit nothing was added to.
  useEffect(
    () => () => {
      const { projectId, doc } = useEditor.getState();
      void discardIfEmpty(projectId, doc).then((deleted) => {
        if (deleted) void queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
    },
    [queryClient],
  );

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "none" }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="export" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
    </Stack>
  );
}
