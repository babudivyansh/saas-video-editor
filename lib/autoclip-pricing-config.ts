import { prisma } from "@/lib/prisma";
import { AUTOCLIP_PRICING_DEFAULTS, parseAutoClipPricing, type AutoClipPricing } from "@/lib/autoclip-pricing";

/**
 * AutoClip's admin-set prices (the "autoclip_pricing" config row), or the
 * defaults. Its own module, re-exported by lib/autoclip-pipeline.ts, so a
 * price can be read without loading the pipeline and its render queue.
 */
export async function getAutoClipPricing(): Promise<AutoClipPricing> {
  try {
    const row = await prisma.config.findUnique({ where: { key: "autoclip_pricing" } });
    if (!row) return AUTOCLIP_PRICING_DEFAULTS;
    return parseAutoClipPricing(JSON.parse(row.value));
  } catch {
    return AUTOCLIP_PRICING_DEFAULTS;
  }
}
