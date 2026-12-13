import { Stack, useSegments } from "expo-router";
import { OnboardingFrame } from "@/features/onboarding/OnboardingPage";

// The moving photo wall, logo and Skip are mounted once, here, behind and
// over see-through pages, so they carry on while the pages change.
export default function Layout() {
  const segments = useSegments();
  return (
    <OnboardingFrame page={segments[segments.length - 1] ?? "welcome"}>
      <Stack screenOptions={{ headerShown: false, animation: "fade", contentStyle: { backgroundColor: "transparent" } }} />
    </OnboardingFrame>
  );
}
