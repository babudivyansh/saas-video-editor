import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { BottomSheet, Button, ToastProvider, useToast } from "..";

// A Modal is its own window above the app: a toast has to show inside the
// open sheet, once, and go back to the app when the sheet closes.
function Demo() {
  const toast = useToast();
  const [open, setOpen] = useState(true);
  return (
    <>
      <Text>App</Text>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Sheet">
        <Button label="Save" onPress={() => toast("Saved.", "success")} />
        <Button label="Save and close" onPress={() => (toast("Done.", "success"), setOpen(false))} />
      </BottomSheet>
    </>
  );
}
const inModal = (text: string) => {
  let n = screen.getByText(text) as { parent: unknown; type?: unknown } | null;
  while (n) {
    if (n.type === "Modal" || n.type === "RCTModalHostView") return true;
    n = n.parent as typeof n;
  }
  return false;
};

test("a toast shows inside the open sheet, and in the app once it's closed", async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 400, height: 800 }, insets: { top: 24, bottom: 24, left: 0, right: 0 } }}>
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await act(async () => fireEvent.press(screen.getByRole("button", { name: "Save" })));
  expect(screen.getAllByText("Saved.")).toHaveLength(1);
  expect(inModal("Saved.")).toBe(true);
  await act(async () => fireEvent.press(screen.getByRole("button", { name: "Save and close" })));
  expect(screen.getAllByText("Done.")).toHaveLength(1);
  expect(inModal("Done.")).toBe(false);
});
