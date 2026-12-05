// Server half of the admin template overrides: the Config-row read (the
// knobs, clamping and merge live in template-overrides.ts, client-safe).

import { prisma } from "@/lib/prisma";
import { TEMPLATE_OVERRIDES_KEY, sanitizeOverrides, type TemplateOverrides } from "./template-overrides";

/** Reads the row. Any failure = no overrides. */
export async function loadTemplateOverrides(templateIds: readonly string[]): Promise<TemplateOverrides> {
  try {
    const row = await prisma.config.findUnique({ where: { key: TEMPLATE_OVERRIDES_KEY } });
    return row ? sanitizeOverrides(JSON.parse(row.value), templateIds) : {};
  } catch {
    return {};
  }
}
