import { SchemaType } from "@google/generative-ai";
import type { AssistantLink } from "@clipiro/shared";
import { formatStoredMoney } from "@/lib/currency-shared";
import { buildAccount, buildUsage, describeReason } from "@/lib/mobile/account";
import { listInvoices } from "@/lib/mobile/billing";
import { PLAN_NAME } from "@/lib/plans/tiers";
import { prisma } from "@/lib/prisma";
import { projectHref } from "@/lib/project-links";
import { ASSISTANT_PAGES } from "../pages";
import type { Tool } from "./types";

// The account, read-only: balances, spending, payments, and why something
// failed. Web only: the Android app may not point people at buying
// (docs/mobile/BILLING.md). Changing any of it happens on its own screen.

const day = (iso: string | Date, tz: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: tz });
const FAILED_SINCE_DAYS = 30;
const LAST = 5;

export const ACCOUNT_TOOLS: Record<string, Tool> = {
  get_balance: {
    level: "read",
    clients: ["web"],
    status: "Checking your balance…",
    declaration: {
      name: "get_balance",
      description: "The person's plan, renewal date, Clip Minutes and AI credits left, and where they went recently. Shows it as a card.",
      parameters: { type: SchemaType.OBJECT, properties: {} },
    },
    run: async (ctx) => {
      const [account, usage] = await Promise.all([buildAccount(ctx.userId), buildUsage(ctx.userId, ctx.tz, ctx.now)]);
      if (!account) return { result: { error: "No account found." } };
      const { plan, clipMinutes, aiCredits } = account;
      const week = usage.days.reduce((s, d) => ({ minutes: s.minutes + d.minutes, credits: s.credits + d.credits }), { minutes: 0, credits: 0 });
      const name = PLAN_NAME[plan.tier];
      return {
        card: { type: "balance", plan: name, minutes: clipMinutes.remaining, credits: aiCredits.remaining, week, creditsByTool: usage.creditsByTool },
        result: {
          plan: name,
          billed: plan.term,
          ...(plan.renewsAt ? { [plan.cancelAtPeriodEnd ? "endsOn" : "renewsOn"]: day(plan.renewsAt, ctx.tz) } : {}),
          clipMinutes,
          aiCredits,
          spentLast7Days: week,
          creditsLast30DaysByTool: usage.creditsByTool,
          // With more tools the model sometimes left the card to speak for itself (Sprint 7 request set).
          note: "Answer what they asked in a sentence or two from these numbers; a card shows them too.",
        },
      };
    },
  },

  list_payments: {
    level: "read",
    clients: ["web"],
    status: "Looking at your payments…",
    declaration: {
      name: "list_payments",
      description: "The person's latest payments and invoices, shown as links to Billing history.",
      parameters: { type: SchemaType.OBJECT, properties: {} },
    },
    run: async (ctx) => {
      const all = await listInvoices(ctx.userId);
      if (!all.length) return { result: { payments: [], note: "No payments on this account." } };
      const rows = all.slice(0, LAST).map((p) => ({ label: p.label, amount: formatStoredMoney(p.amount, p.currency), status: p.status, date: day(p.createdAt, ctx.tz), invoice: p.invoiceNumber }));
      const items: AssistantLink[] = rows.map((r) => ({ kind: "invoice", label: r.label, detail: [r.amount, r.status, r.date].join(" · "), href: ASSISTANT_PAGES["billing-history"]!.href }));
      return { card: { type: "links", items }, result: { payments: rows, total: all.length, note: "Amounts are on the card; don't repeat them." } };
    },
  },

  explain_failures: {
    level: "read",
    clients: ["web"],
    status: "Looking into what went wrong…",
    declaration: {
      name: "explain_failures",
      description: "The person's recent failed projects, exports and AI tool runs: why each failed, if known, and whether its minutes or credits came back.",
      parameters: { type: SchemaType.OBJECT, properties: {} },
    },
    run: async (ctx) => {
      const since = new Date(ctx.now.getTime() - FAILED_SINCE_DAYS * 86_400_000);
      const [projects, runs] = await Promise.all([
        prisma.project.findMany({
          where: { userId: ctx.userId, status: "failed", updatedAt: { gte: since } },
          orderBy: { updatedAt: "desc" },
          take: LAST,
          select: { id: true, title: true, productType: true, failureReason: true, updatedAt: true },
        }),
        prisma.generation.findMany({
          where: { userId: ctx.userId, status: { in: ["failed", "refunded"] }, createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          take: LAST,
          select: { id: true, toolSlug: true, status: true, creditsCost: true, createdAt: true },
        }),
      ]);
      if (!projects.length && !runs.length) return { result: { failures: [], note: `Nothing has failed in the last ${FAILED_SINCE_DAYS} days.` } };

      // A refund's refId carries the id of what it was for ("auto-clip:<project>",
      // or the generation's own id), so one look at each ledger covers them all.
      const ids = [...projects, ...runs].map((x) => x.id);
      const refunds = { userId: ctx.userId, reason: { startsWith: "refund:" }, OR: ids.map((id) => ({ refId: { contains: id } })) };
      const [minutes, credits] = await Promise.all([
        prisma.minuteTransaction.findMany({ where: refunds, select: { refId: true, delta: true } }),
        prisma.creditTransaction.findMany({ where: refunds, select: { refId: true, delta: true } }),
      ]);
      const back = (id: string) => {
        const sum = (rows: { refId: string | null; delta: number }[]) => rows.reduce((s, r) => s + (r.refId?.includes(id) ? r.delta : 0), 0);
        const parts = [[sum(minutes), "Clip Minutes"], [sum(credits), "AI credits"]].filter(([n]) => (n as number) > 0).map(([n, unit]) => `${n} ${unit}`);
        return parts.length ? `${parts.join(" and ")} returned` : null;
      };
      return {
        ...(projects.length
          ? { card: { type: "links" as const, items: projects.map((p) => ({ kind: "project" as const, label: p.title, detail: p.failureReason ?? "Failed", href: p.productType === "editor" ? `/dashboard/editor?projectId=${encodeURIComponent(p.id)}` : projectHref(p.id) })) } }
          : {}),
        result: {
          failures: [
            ...projects.map((p) => ({ what: p.title, kind: p.productType === "editor" ? "edit" : "AutoClip", when: day(p.updatedAt, ctx.tz), reason: p.failureReason ?? "not recorded", refund: back(p.id) ?? "no refund on record" })),
            // The stored error is for us (it can name providers), so it isn't passed on.
            ...runs.map((r) => ({
              what: describeReason(`spend:${r.toolSlug}`).label,
              kind: "AI tool",
              when: day(r.createdAt, ctx.tz),
              reason: "an error on our side",
              refund: back(r.id) ?? (r.creditsCost === 0 ? "it was free" : r.status === "refunded" ? "refunded" : "no refund on record"),
            })),
          ],
          note: "If a refund is missing, send them to Messages (open_page settings-messages).",
        },
      };
    },
  },
};
