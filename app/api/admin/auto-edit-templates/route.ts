import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAdmin, parseBody } from "@/lib/admin/api";
import { auditAdminAction, auditIp } from "@/lib/admin/audit";
import { AUTO_EDIT_TEMPLATES } from "@/lib/auto-edit/templates";
import { TEMPLATE_OVERRIDES_KEY, TUNABLE, sanitizeOverrides, tunableValues } from "@/lib/auto-edit/template-overrides";
import { loadTemplateOverrides } from "@/lib/auto-edit/template-overrides-db";

// Admin tuning for Autopilot's trend templates (PRD: "the admin can tune them
// from data"): a few numeric knobs per template over the built-in recipe, one
// Config row, applied to the next edit with no deploy. Values are clamped to
// safe ranges; null clears a knob back to the built-in value.

const ids: string[] = AUTO_EDIT_TEMPLATES.map((t) => t.id);

const patchSchema = z.object({
  templateId: z.string().refine((id) => ids.includes(id), "Unknown template"),
  values: z.record(z.string(), z.number().nullable()),
}).strict();

function defaults() {
  return Object.fromEntries(AUTO_EDIT_TEMPLATES.map((t) => [t.id, { label: t.label, values: tunableValues(t) }]));
}

export const GET = withAdmin(async () => {
  return NextResponse.json({ overrides: await loadTemplateOverrides(ids), defaults: defaults(), tunable: TUNABLE });
});

export const PATCH = withAdmin(async (req, { admin }) => {
  const body = await parseBody(req, patchSchema);
  const current = await loadTemplateOverrides(ids);
  const mine = { ...(current[body.templateId] ?? {}) } as Record<string, number>;
  for (const [k, v] of Object.entries(body.values)) {
    if (v === null) delete mine[k];
    else mine[k] = v;
  }
  const next = sanitizeOverrides({ ...current, [body.templateId]: mine }, ids);
  await prisma.config.upsert({
    where: { key: TEMPLATE_OVERRIDES_KEY },
    update: { value: JSON.stringify(next) },
    create: { key: TEMPLATE_OVERRIDES_KEY, value: JSON.stringify(next) },
  });
  await auditAdminAction(admin.userId, "auto_edit_templates.updated", body.templateId, {
    before: current[body.templateId] ?? {},
    after: next[body.templateId] ?? {},
    ip: auditIp(req),
  });
  return NextResponse.json({ overrides: next });
});
