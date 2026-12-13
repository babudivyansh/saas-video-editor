import type { ComponentProps } from "react";
import { useSegments } from "expo-router";
import type { Tabs } from "expo-router/js-tabs";
import { TabBar, type TabKey } from "@/components";
import { hidesTabBar } from "./fullScreen";

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0];

const KEYS: TabKey[] = ["home", "projects", "create", "social", "you"];

// Connects the design-system TabBar to Expo Router's tab navigator.
// Emits `tabPress` like the stock bar does, so pressing the active tab pops
// its stack back to the tab's root screen.
export function RouterTabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const segments = useSegments();
  const current = state.routes[state.index]?.name;
  if (hidesTabBar(segments)) return null;
  const active = (KEYS.includes(current as TabKey) ? current : "home") as TabKey;

  return (
    <TabBar
      active={active}
      onSelect={(key) => {
        const route = state.routes.find((r) => r.name === key);
        if (!route) return;
        const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
        if (!event.defaultPrevented && key !== current) navigateToTab(route.key);
      }}
    />
  );
}
