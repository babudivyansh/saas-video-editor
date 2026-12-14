// The screens Clipiro AI can send someone to on the web. The model picks an id
// from this list, so it can't send anyone to a page that doesn't exist. Tools
// come from the product's own link list; the rest are the sidebar, Settings
// and Billing. Security, payment and account changes are only ever done on
// these screens, by the person (PRD section 5, level L3).

import { ALL_TOOLS } from "@/app/components/featureLinks";
import { SETTINGS_SECTIONS } from "@/app/components/settings/sections";

export interface AssistantPage {
  label: string;
  detail: string;
  href: string;
}

const SETTINGS: Record<(typeof SETTINGS_SECTIONS)[number], [label: string, detail: string]> = {
  general: ["Settings", "Your account at a glance"],
  profile: ["Profile", "Name, photo and email address"],
  security: ["Security", "Password and two-factor authentication"],
  sessions: ["Sessions", "Devices that are signed in"],
  notifications: ["Notification settings", "Which emails you get"],
  "api-keys": ["API keys", "Create and revoke keys"],
  messages: ["Messages", "Write to Clipiro support"],
  preferences: ["Preferences", "Language"],
  privacy: ["Privacy", "Download your data"],
  "danger-zone": ["Danger zone", "Deactivate or delete your account"],
};

export const ASSISTANT_PAGES: Record<string, AssistantPage> = {
  home: { label: "Home", detail: "Start something new", href: "/dashboard" },
  projects: { label: "Your projects", detail: "Projects and their clips", href: "/dashboard/projects" },
  assets: { label: "Assets", detail: "Your uploads and results", href: "/dashboard/assets" },
  "ai-tools": { label: "AI Tools", detail: "Every tool in one place", href: "/dashboard/tools" },
  "social-tracker": { label: "Social Tracker", detail: "Accounts, views and other analytics", href: "/dashboard/social-tracker" },
  posts: { label: "Posts", detail: "Scheduled and published posts", href: "/dashboard/social-tracker/posts" },
  "new-post": { label: "New post", detail: "Post or schedule a video", href: "/dashboard/social-tracker/new" },
  "social-accounts": { label: "Connected accounts", detail: "Connect or disconnect YouTube, Instagram and Facebook", href: "/dashboard/social-tracker/settings" },
  "earn-credits": { label: "Earn Credits", detail: "Your referral link", href: "/dashboard/referral" },
  ...Object.fromEntries(ALL_TOOLS.map((t) => [t.slug, { label: t.title, detail: t.desc, href: t.href }])),
  ...Object.fromEntries(SETTINGS_SECTIONS.map((s) => [s === "general" ? "settings" : `settings-${s}`, { label: SETTINGS[s][0], detail: SETTINGS[s][1], href: `/dashboard/settings/${s}` }])),
  billing: { label: "Billing", detail: "Your plan and renewal date", href: "/dashboard?billing=1" },
  "billing-plans": { label: "Plans", detail: "Compare, start or change a plan", href: "/dashboard?billing=1&view=plans" },
  "billing-manage": { label: "Manage plan", detail: "Cancel or resume your subscription", href: "/dashboard?billing=1&view=manage" },
  "billing-top-up": { label: "Top up", detail: "Buy Clip Minutes or AI credits", href: "/dashboard?billing=1&tab=topup" },
  "billing-usage": { label: "Usage", detail: "Where your minutes and credits went", href: "/dashboard?billing=1&tab=usage" },
  "billing-history": { label: "Billing history", detail: "Payments and invoices", href: "/dashboard?billing=1&tab=history" },
};
