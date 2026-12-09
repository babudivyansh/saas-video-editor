import { mobileError, webError } from "@/lib/mobile/http";

/**
 * The web's caption-look refusals in the app's words and codes: a template
 * above the plan (`template_locked`), the plan's limit (`template_limit`), or a
 * failed check.
 */
export function lookRefusal(r: { status: number; json: Record<string, unknown> }): Response {
  if (r.json.error === "template_locked") return mobileError(403, "That template is on a higher plan.", { code: "plan_required", requiredTier: r.json.requiredTier });
  if (r.json.error === "template_limit") {
    return mobileError(403, `Your plan keeps ${r.json.limit} saved look${r.json.limit === 1 ? "" : "s"}. Delete one to save another.`, { code: "look_limit", limit: r.json.limit });
  }
  const issue = Array.isArray(r.json.issues) ? (r.json.issues[0] as { message?: string } | undefined)?.message : undefined;
  if (r.status === 400 && issue) return mobileError(400, issue);
  return webError(r);
}
