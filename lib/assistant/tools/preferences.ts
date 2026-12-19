import { SchemaType } from "@google/generative-ai";
import { isSupportedLocale, SUPPORTED_LOCALES } from "@/lib/i18n-locales";
import { getNotificationPreference, upsertNotificationPreference } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { str } from "./args";
import type { ActionPlan, ActTool, ReadTool, Tool } from "./types";

// Their language and which emails they get (PRD S8-4), with Undo. The same
// fields the Settings pages change (app/api/auth/profile, app/api/notification-
// preferences). After a language change the card sets the language cookie and
// refreshes the page, as Settings' own language switcher does.

/** The emails they can turn on or off, as Settings → Notifications names them (SettingsNotifications.categories). */
export const EMAILS = {
  usageAlerts: "Usage Alerts",
  creditAlerts: "Billing & Credit Alerts",
  productUpdates: "Product Updates",
  weeklySummary: "Weekly Summary",
  featureReleases: "Feature Releases",
  reviewPrompts: "Review Prompts",
  marketingEmails: "Re-engagement Emails",
  newsletter: "Newsletter",
} as const;
type Email = keyof typeof EMAILS;
const EMAIL_KEYS = Object.keys(EMAILS) as Email[];

type Fact = NonNullable<ActionPlan["items"][number]["facts"]>[number];

/** A language by code, English name or its own name ("hindi", "हिन्दी", "hi"). */
export function pickLocale(words: string): string | null {
  const w = words.trim().toLowerCase();
  if (!w) return null;
  if (isSupportedLocale(w)) return w;
  const english = (code: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(code)?.toLowerCase() ?? "";
  return SUPPORTED_LOCALES.find((l) => l.name.toLowerCase() === w || english(l.code) === w || english(l.code).startsWith(w.slice(0, 4)))?.code ?? null;
}
const localeName = (code: string) => SUPPORTED_LOCALES.find((l) => l.code === code)?.name ?? code;

const getPreferences: ReadTool = {
  level: "read",
  clients: ["web"],
  status: "Looking at your settings…",
  declaration: {
    name: "get_preferences",
    description: "Their language and which emails they get.",
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  run: async (ctx) => {
    const [user, pref] = await Promise.all([prisma.user.findUnique({ where: { id: ctx.userId }, select: { preferredLanguage: true } }), getNotificationPreference(ctx.userId)]);
    return { result: { language: localeName(user?.preferredLanguage ?? "en"), emails: Object.fromEntries(EMAIL_KEYS.map((k) => [EMAILS[k], pref[k] ? "on" : "off"])) } };
  },
};

const changePreferences: ActTool = {
  level: "undo",
  clients: ["web"],
  status: "Changing your settings…",
  declaration: {
    name: "change_preferences",
    description: `Changes Clipiro's language for them, and turns emails on or off. Happens at once, with an Undo button. Languages: ${SUPPORTED_LOCALES.map((l) => l.name).join(", ")}. Emails: ${EMAIL_KEYS.join(", ")}. Security emails, receipts and messages about their account can't be turned off.`,
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        language: { type: SchemaType.STRING, description: "The language for Clipiro's screens." },
        emailsOn: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING, format: "enum", enum: EMAIL_KEYS }, description: "Emails to turn on." },
        emailsOff: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING, format: "enum", enum: EMAIL_KEYS }, description: "Emails to turn off. All of them for \"no more emails\"." },
      },
    },
  },
  prepare: async (_ctx, args) => {
    const asked = str(args.language, 40);
    const language = asked ? pickLocale(asked) : null;
    if (asked && !language) return { error: `Clipiro isn't in that language yet. It's in: ${SUPPORTED_LOCALES.map((l) => l.name).join(", ")}.` };
    const list = (v: unknown) => (Array.isArray(v) ? v : []).filter((k): k is Email => typeof k === "string" && k in EMAILS);
    const on = list(args.emailsOn);
    const off = list(args.emailsOff).filter((k) => !on.includes(k));
    if (!language && !on.length && !off.length) return { error: "Nothing to change. Ask what they'd like changed." };
    return { payload: { ids: ["settings"], ...(language ? { language } : {}), emails: Object.fromEntries([...on.map((k) => [k, true]), ...off.map((k) => [k, false])]) } };
  },
  describe: async (_ctx, p) => {
    const emails = p.emails as Partial<Record<Email, boolean>>;
    const facts: Fact[] = [
      ...(p.language ? [{ key: "language" as const, value: localeName(p.language as string) }] : []),
      // The key: the card names it in their language, with Settings' own words.
      ...(Object.entries(emails) as [Email, boolean][]).map(([k, v]) => ({ key: (v ? "emailOn" : "emailOff") as Fact["key"], value: k })),
    ];
    return { kind: p.language ? "changeLanguage" : "changeEmails", title: p.language ? "Change the language" : "Change your emails", href: "/dashboard/settings/notifications", items: [{ id: "settings", label: p.language ? localeName(p.language as string) : "Emails", facts }] };
  },
  perform: async (ctx, p) => {
    const emails = p.emails as Partial<Record<Email, boolean>>;
    const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { preferredLanguage: true } });
    const pref = await getNotificationPreference(ctx.userId);
    const language = typeof p.language === "string" && isSupportedLocale(p.language) ? p.language : null;
    if (language) await prisma.user.update({ where: { id: ctx.userId }, data: { preferredLanguage: language } });
    if (Object.keys(emails).length) await upsertNotificationPreference(ctx.userId, emails);
    return {
      items: { settings: { state: "done" } },
      undo: {
        ...(language ? { language: { from: user?.preferredLanguage ?? "en", to: language } } : {}),
        emails: Object.fromEntries(Object.entries(emails).map(([k, v]) => [k, { from: pref[k as Email], to: v }])),
      },
    };
  },
  // Puts back each setting it changed, unless that one has been changed again since.
  undo: async (ctx, data) => {
    const d = data as { language?: { from: string; to: string }; emails: Record<string, { from: boolean; to: boolean }> };
    let n = 0;
    if (d.language) n += (await prisma.user.updateMany({ where: { id: ctx.userId, preferredLanguage: d.language.to }, data: { preferredLanguage: d.language.from } })).count;
    const pref = await getNotificationPreference(ctx.userId);
    const back = Object.fromEntries(Object.entries(d.emails).filter(([k, v]) => pref[k as Email] === v.to).map(([k, v]) => [k, v.from]));
    if (Object.keys(back).length) {
      await upsertNotificationPreference(ctx.userId, back);
      n += Object.keys(back).length;
    }
    return n;
  },
};

export const PREFERENCE_TOOLS: Record<string, Tool> = { get_preferences: getPreferences, change_preferences: changePreferences };
