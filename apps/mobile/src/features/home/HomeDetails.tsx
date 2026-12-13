import type { Activity, ProjectSummary, Usage } from "@clipiro/shared";
import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { router, type Href } from "expo-router";
import { useState, type ReactNode } from "react";
import { Share, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Button, EmptyState, Icon, ListGroup, ListRow, ProgressBar, ScoreRing, SkeletonCard, useToast } from "@/components";
import { me } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { imageSource } from "@/lib/images";
import { Enter, Float, Press, useCountUp, useFill } from "@/motion";
import { ExpandPage } from "@/motion/expand";
import { colors, radius, text, type } from "@/theme";
import { ClipSheet } from "../projects/ClipSheet";
import { whenEdited } from "../projects/format";
import { ClipGrid } from "../projects/ProjectScreen";
import { PROJECT_STATUS, projectHref } from "../projects/ProjectsScreen";
import { useClipList, useProjectList } from "../projects/queries";
import { dayLabel, useAccount, useActivity } from "../you/queries";
import { homeKeys, useHomeSummary, useLevel, useReferral, useUsage } from "./queries";

// What each Home card opens into (MOTION-004, PRD §8.12): the card grows
// into one of these pages (src/motion/expand.tsx).

const fmt = (n: number) => n.toLocaleString("en-US");
type Query = { isPending: boolean; isError: boolean; error: unknown; refetch: () => Promise<unknown> };

/** Loading, then the error with a retry, then the content. */
function Loaded({ q, what, children }: { q: Query; what: string; children: () => ReactNode }) {
  if (q.isPending) return <SkeletonCard lines={4} />;
  if (q.isError) return <EmptyState tone="error" title={`Couldn’t load ${what}`} body={apiErrorMessage(q.error)} action={{ label: "Try again", onPress: () => void q.refetch() }} />;
  return <>{children()}</>;
}

function Figure({ n, label, center = false }: { n: number; label: string; center?: boolean }) {
  const shown = useCountUp(n, 120);
  return (
    <Enter i={0} style={[styles.figure, center && { justifyContent: "center" }]}>
      <Text style={type(46, "bold", { tracking: -0.03 })} accessibilityLabel={`${fmt(n)} ${label}`}>
        {fmt(shown)}
      </Text>
      <Text style={type(14, "regular", { color: colors.fgMuted })}>{label}</Text>
    </Enter>
  );
}

function Section({ i, title, children }: { i: number; title: string; children: ReactNode }) {
  return (
    <Enter i={i} style={{ gap: 10 }}>
      <Text style={text.label} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </Enter>
  );
}

// ── The week, as bars ─────────────────────────────────────────────────────

const weekday = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
const BAR_H = 96;

function Week({ days, of, unit }: { days: Usage["days"]; of: "minutes" | "credits"; unit: string }) {
  const max = Math.max(1, ...days.map((d) => d[of]));
  const total = days.reduce((sum, d) => sum + d[of], 0);
  const last = days.length - 1;
  return (
    <Enter i={2} style={styles.panel}>
      <View style={styles.between}>
        <Text style={type(14, "semibold")}>Last 7 days</Text>
        <Text style={text.caption}>{total ? `${fmt(total)} ${unit} used` : "Nothing used"}</Text>
      </View>
      <View style={styles.week} accessible accessibilityLabel={days.map((d) => `${weekday(d.date)} ${d[of]} ${unit}`).join(", ")}>
        {days.map((d, i) => (
          <View key={d.date} style={styles.day}>
            <Text style={type(11, "medium", { color: colors.fgMuted })} maxFontSizeMultiplier={1.2}>
              {d[of] || " "}
            </Text>
            <DayBar i={i} share={d[of] / max} today={i === last} />
            <Text style={type(11, "regular", { color: i === last ? colors.fg : colors.fgSubtle })} maxFontSizeMultiplier={1.2}>
              {weekday(d.date)}
            </Text>
          </View>
        ))}
      </View>
    </Enter>
  );
}

function DayBar({ i, share, today }: { i: number; share: number; today: boolean }) {
  const up = useFill(1, 220 + i * 60);
  const grow = useAnimatedStyle(() => ({ transform: [{ scaleY: up.value }] }));
  const height = share > 0 ? Math.max(8, Math.round(BAR_H * share)) : 4;
  const color = share === 0 ? colors.surface3 : today ? colors.emeraldBright : colors.emerald;
  return (
    <View style={styles.barBox}>
      <Animated.View style={[styles.bar, { height, backgroundColor: color, transformOrigin: "bottom" }, grow]} />
    </View>
  );
}

// ── What was spent ────────────────────────────────────────────────────────

function Spent({ unit, empty }: { unit: Activity["unit"]; empty: string }) {
  const activity = useActivity();
  const [now] = useState(() => new Date());
  const rows = (activity.data ?? []).filter((x) => x.unit === unit).slice(0, 8);
  return (
    <Loaded q={activity} what="your activity">
      {() =>
        rows.length === 0 ? (
          <Text style={text.caption}>{empty}</Text>
        ) : (
          <Section i={4} title="Recent">
            <ListGroup>
              {rows.map((x, i) => (
                <ListRow
                  key={x.id}
                  first={i === 0}
                  title={x.label}
                  subtitle={dayLabel(x.at, now)}
                  accessibilityLabel={`${x.label}, ${dayLabel(x.at, now)}, ${x.delta > 0 ? "plus" : "minus"} ${fmt(Math.abs(x.delta))} ${unit}`}
                  trailing={<Text style={type(14, "medium", { mono: true, color: x.delta > 0 ? colors.emeraldBright : colors.fg })}>{`${x.delta > 0 ? "+" : "−"}${fmt(Math.abs(x.delta))}`}</Text>}
                />
              ))}
            </ListGroup>
          </Section>
        )
      }
    </Loaded>
  );
}

export function MinutesDetail() {
  const account = useAccount();
  const usage = useUsage();
  const m = account.data?.clipMinutes;
  return (
    <ExpandPage title="Clip minutes" onRefresh={() => Promise.all([account.refetch(), usage.refetch()])}>
      <Loaded q={account} what="your balance">
        {() => (
          <>
            <Enter i={0} style={styles.ring}>
              <ScoreRing value={m!.remaining} max={Math.max(m!.allowance, m!.remaining, 1)} size={150} icon="clock" label={`${fmt(m!.remaining)} clip minutes left`} />
            </Enter>
            <Figure n={m!.remaining} label="minutes left" center />
          </>
        )}
      </Loaded>
      <Loaded q={usage} what="your week">
        {() => <Week days={usage.data!.days} of="minutes" unit="min" />}
      </Loaded>
      <Spent unit="minutes" empty="AutoClip uses one minute for each minute of video you give it." />
    </ExpandPage>
  );
}

export function CreditsDetail() {
  const account = useAccount();
  const usage = useUsage();
  const tools = usage.data?.creditsByTool ?? [];
  const total = tools.reduce((sum, t) => sum + t.credits, 0);
  return (
    <ExpandPage title="AI credits" onRefresh={() => Promise.all([account.refetch(), usage.refetch()])}>
      <Loaded q={account} what="your balance">
        {() => <Figure n={account.data!.aiCredits.remaining} label="credits left" />}
      </Loaded>
      <Loaded q={usage} what="your usage">
        {() => (
          <>
            {tools.length ? (
              <Enter i={1} style={styles.panel}>
                <Text style={type(14, "semibold")}>Where they went in 30 days</Text>
                {tools.map((t) => (
                  <View key={t.label} style={{ gap: 6 }}>
                    <View style={styles.between}>
                      <Text style={[type(14, "regular"), { flex: 1 }]} numberOfLines={1}>
                        {t.label}
                      </Text>
                      <Text style={text.caption}>{fmt(t.credits)}</Text>
                    </View>
                    <ProgressBar value={t.credits} max={total} label={`${t.label}, ${fmt(t.credits)} credits`} />
                  </View>
                ))}
              </Enter>
            ) : null}
            <Week days={usage.data!.days} of="credits" unit="credits" />
          </>
        )}
      </Loaded>
      <Spent unit="credits" empty="The AI tools use credits. Each one shows its cost before you start." />
      <Enter i={5}>
        <Button label="All credits and activity" variant="secondary" size="sm" fullWidth onPress={() => router.push("/you/credits")} />
      </Enter>
    </ExpandPage>
  );
}

export function ClipsDetail() {
  const clips = useClipList();
  const [openId, setOpenId] = useState<string | null>(null);
  const items = clips.items.slice(0, 30);
  return (
    <ExpandPage title="Total clips" onRefresh={clips.refetch}>
      <Loaded q={clips} what="your clips">
        {() =>
          clips.total === 0 ? (
            <EmptyState icon="scissors" title="No clips yet" body="Run AutoClip on a long video and your best moments land here." action={{ label: "Start AutoClipping", onPress: () => router.push("/create/autoclip") }} />
          ) : (
            <>
              <Figure n={clips.total} label={clips.total === 1 ? "clip made" : "clips made"} />
              <Enter i={1}>
                <ClipGrid clips={items} onOpen={(c) => setOpenId(c.id)} empty="" />
              </Enter>
              <Enter i={3}>
                <Button label="See all by shape" variant="secondary" size="sm" fullWidth onPress={() => router.push("/projects/videos-reels-shorts")} />
              </Enter>
            </>
          )
        }
      </Loaded>
      <ClipSheet clip={items.find((c) => c.id === openId) ?? null} onClose={() => setOpenId(null)} />
    </ExpandPage>
  );
}

export function ActiveDetail() {
  const summary = useHomeSummary();
  const active = useProjectList({ status: "active" });
  const running = active.items.filter((p) => p.status !== "draft");
  const drafts = active.items.filter((p) => p.status === "draft");
  const progress = summary.data?.projects.renderProgress;
  return (
    <ExpandPage title="Active projects" onRefresh={() => Promise.all([summary.refetch(), active.refetch()])}>
      <Loaded q={active} what="your projects">
        {() =>
          active.total === 0 ? (
            <EmptyState icon="projects" title="Nothing in progress" body="Runs and drafts you haven’t finished show up here." action={{ label: "Start AutoClipping", onPress: () => router.push("/create/autoclip") }} />
          ) : (
            <>
              <Figure n={active.total} label="in progress" />
              {running.length ? (
                <Section i={1} title="Working on it">
                  {progress != null ? <ProgressBar value={progress} color={colors.info} label={`Rendering, ${Math.round(progress)}%`} /> : null}
                  {running.map((p, i) => (
                    <ProjectRow key={p.id} i={2 + i} p={p} />
                  ))}
                </Section>
              ) : null}
              {drafts.length ? (
                <Section i={3} title="Drafts">
                  {drafts.map((p, i) => (
                    <ProjectRow key={p.id} i={3 + i} p={p} />
                  ))}
                </Section>
              ) : null}
              {active.items.length < active.total ? <Button label="See all projects" variant="secondary" size="sm" fullWidth onPress={() => router.push("/projects")} /> : null}
            </>
          )
        }
      </Loaded>
    </ExpandPage>
  );
}

function ProjectRow({ i, p }: { i: number; p: ProjectSummary }) {
  const status = PROJECT_STATUS[p.status].label;
  return (
    <Enter i={i}>
      <Press to={0.98} onPress={() => router.push(projectHref(p))} accessibilityRole="button" accessibilityLabel={`${p.title}, ${status}`} style={styles.project}>
        <View style={styles.thumb}>
          <Image source={imageSource(p.thumbnailUrl)} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type(15, "semibold")} numberOfLines={1}>
            {p.title}
          </Text>
          <Text style={text.caption}>
            {status} · {whenEdited(p.updatedAt)}
          </Text>
        </View>
        <Icon name="chevronRight" size={16} color={colors.fgMuted} />
      </Press>
    </Enter>
  );
}

/** Where each XP task is done in the app (lib/quest-config.ts ids). Any other is done on the web. */
const TASK_HREF: Record<string, Href> = {
  "first-clip": "/create/autoclip",
  "hear-yourself-out": { pathname: "/create/ai-media", params: { tab: "voiceover" } },
  "picture-this": { pathname: "/create/ai-media", params: { tab: "image" } },
  "first-export": "/projects/drafts",
  "explore-toolbox": "/home/recommended-tools",
  "complete-profile": "/you",
  "track-account": "/social",
  "refer-friend": "/home/earn",
};

export function LevelDetail() {
  const level = useLevel();
  const l = level.data;
  const todo = l?.tasks.filter((t) => !t.done) ?? [];
  const done = l?.tasks.filter((t) => t.done) ?? [];
  return (
    <ExpandPage title="Creator level" onRefresh={level.refetch}>
      <Loaded q={level} what="your level">
        {() => (
          <>
            <Enter i={0} style={[styles.ring, { gap: 12 }]}>
              <ScoreRing value={l!.xp} max={l!.nextLevelXp} size={150} icon="star" label={`${fmt(l!.xp)} of ${fmt(l!.nextLevelXp)} XP`} />
              <Text style={type(22, "bold")}>{l!.level}</Text>
              <Text style={text.caption}>{l!.nextLevel ? `${fmt(l!.nextLevelXp - l!.xp)} XP to ${l!.nextLevel}` : "You’ve reached the top level"}</Text>
            </Enter>
            {todo.length ? (
              <Section i={2} title="Earn XP">
                <ListGroup>
                  {todo.map((t, i) => {
                    const href = TASK_HREF[t.id];
                    return (
                      <ListRow
                        key={t.id}
                        first={i === 0}
                        title={t.title}
                        subtitle={href ? undefined : "On clipiro.com"}
                        trailing={<Text style={type(14, "semibold", { color: colors.emeraldBright })}>+{t.xp} XP</Text>}
                        onPress={href ? () => router.push(href) : undefined}
                      />
                    );
                  })}
                </ListGroup>
              </Section>
            ) : null}
            {done.length ? (
              <Section i={4} title={`Done · ${done.length}`}>
                <ListGroup>
                  {done.map((t, i) => (
                    <ListRow key={t.id} first={i === 0} title={t.title} leading={<Icon name="check" size={18} color={colors.emeraldBright} strokeWidth={2.4} />} trailing={<Text style={text.caption}>{t.xp} XP</Text>} />
                  ))}
                </ListGroup>
              </Section>
            ) : null}
          </>
        )}
      </Loaded>
    </ExpandPage>
  );
}

const STEPS = [
  { title: "Share your link", body: "With anyone who makes videos." },
  { title: "They pick a plan", body: "Signing up through your link counts as yours." },
  { title: "You earn while they stay", body: "A share of every payment they make." },
];

export function EarnDetail() {
  const toast = useToast();
  const qc = useQueryClient();
  const referral = useReferral();
  const [joining, setJoining] = useState(false);
  const r = referral.data;
  const join = async () => {
    setJoining(true);
    try {
      qc.setQueryData(homeKeys.referral, await me.joinReferral());
    } catch (e) {
      toast(apiErrorMessage(e), "error");
    } finally {
      setJoining(false);
    }
  };
  const copy = async (link: string) => {
    await Clipboard.setStringAsync(link);
    toast("Link copied.", "success");
  };
  return (
    <ExpandPage title="Earn credits" onRefresh={referral.refetch}>
      <Float style={styles.gift} by={8}>
        <Icon name="gift" size={64} color={colors.emeraldBright} strokeWidth={1.4} />
      </Float>
      <Loaded q={referral} what="your referral link">
        {() => (
          <>
            <Enter i={0} style={{ alignItems: "center", gap: 4 }}>
              <Text style={[type(28, "bold", { tracking: -0.03 }), { textAlign: "center" }]}>{r!.percent}% of every payment</Text>
              <Text style={text.caption}>from people who subscribe with your link</Text>
            </Enter>
            {r!.link ? (
              <Enter i={1} style={styles.panel}>
                <Text style={type(14, "regular", { mono: true })} selectable numberOfLines={2}>
                  {r!.link}
                </Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Button label="Share" icon="social" iconPosition="start" size="sm" style={{ flex: 1 }} onPress={() => void Share.share({ message: r!.link! })} />
                  <Button label="Copy" icon="link" iconPosition="start" variant="secondary" size="sm" style={{ flex: 1 }} onPress={() => void copy(r!.link!)} />
                </View>
                <Text style={text.caption}>{r!.signups ? `${fmt(r!.signups)} signed up, ${fmt(r!.paying)} on a paid plan.` : "Nobody has used it yet."} Earnings and payouts are on clipiro.com.</Text>
              </Enter>
            ) : (
              <Enter i={1}>
                <Button label="Get my link" fullWidth loading={joining} onPress={() => void join()} />
              </Enter>
            )}
          </>
        )}
      </Loaded>
      {STEPS.map((s, i) => (
        <Enter key={s.title} i={2 + i} style={styles.step}>
          <View style={styles.stepNo}>
            <Text style={type(14, "bold", { color: colors.emeraldBright })}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={type(15, "semibold")}>{s.title}</Text>
            <Text style={text.caption}>{s.body}</Text>
          </View>
        </Enter>
      ))}
    </ExpandPage>
  );
}

const styles = StyleSheet.create({
  figure: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  ring: { alignItems: "center", paddingTop: 8 },
  panel: { gap: 14, padding: 16, borderRadius: radius.card, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  week: { flexDirection: "row", gap: 8 },
  day: { flex: 1, alignItems: "center", gap: 6 },
  barBox: { height: BAR_H, alignSelf: "stretch", justifyContent: "flex-end" },
  bar: { borderRadius: 6 },
  project: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: radius.tile, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  thumb: { width: 44, height: 60, borderRadius: 10, overflow: "hidden", backgroundColor: colors.surface3 },
  gift: { alignItems: "center", paddingVertical: 16 },
  step: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 4 },
  stepNo: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.tint, borderWidth: 1, borderColor: colors.tintBorder },
});
