import { Stack } from "expo-router";
import { colors } from "@/theme";

// Home's sections open over Home (a see-through route that draws itself out
// of the card: src/motion/expand.tsx), so Home stays visible behind them.
const OVER_HOME = { presentation: "transparentModal", animation: "none", contentStyle: { backgroundColor: "transparent" } } as const;

// A link straight to a section still has Home behind it.
export const unstable_settings = { anchor: "index" };

export default function Layout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="index" />
      {(["minutes", "credits", "clips", "active", "level", "earn"] as const).map((name) => (
        <Stack.Screen key={name} name={name} options={OVER_HOME} />
      ))}
    </Stack>
  );
}
