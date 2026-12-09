// HOME-006: the newest feature announcement on Home (an admin's
// "featureReleases" FeatureAnnouncement), until it's dismissed. Its button
// opens the app's screen for it, or the website when the app has none.

import type { HomeSummary } from "@clipiro/shared";
import * as SecureStore from "expo-secure-store";
import { router, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, Icon, IconButton } from "@/components";
import { colors, radius, type } from "@/theme";

const KEY = "clipiro.announcementDismissed";

export function AnnouncementCard({ a }: { a: NonNullable<HomeSummary["announcement"]> }) {
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void SecureStore.getItemAsync(KEY)
      .then((v) => setDismissed(v))
      .catch(() => setDismissed(null));
  }, []);
  if (dismissed === undefined || dismissed === a.id) return null;

  const dismiss = () => {
    setDismissed(a.id);
    void SecureStore.setItemAsync(KEY, a.id).catch(() => {});
  };
  const open = () => {
    if (a.href) router.push(a.href as Href);
    else if (a.webUrl) void WebBrowser.openBrowserAsync(a.webUrl);
  };

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.head}>
        <View style={styles.badge}>
          <Icon name="sparkle" size={14} color={colors.emeraldBright} />
          <Text style={type(11, "bold", { color: colors.emeraldBright, tracking: 0.06 })}>NEW</Text>
        </View>
        <View style={{ flex: 1 }} />
        <IconButton icon="close" accessibilityLabel={`Dismiss “${a.title}”`} variant="plain" size={44} iconSize={18} onPress={dismiss} />
      </View>
      <Text style={type(16, "bold")}>{a.title}</Text>
      <Text style={type(13, "regular", { color: colors.fgMuted, lineHeight: 1.45 })} numberOfLines={4}>
        {a.body}
      </Text>
      {a.ctaLabel && (a.href || a.webUrl) ? <Button label={a.ctaLabel} variant="secondary" size="sm" icon={a.href ? "arrowRight" : "globe"} iconPosition="end" onPress={open} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 16, borderRadius: radius.card, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.tintBorder },
  head: { flexDirection: "row", alignItems: "center", marginBottom: -8 },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.tint },
});
