/**
 * True when an Accept header asks for Markdown over HTML. Browsers and search
 * crawlers never name text/markdown, so they always get the HTML page; a
 * wildcard alone doesn't count either.
 */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const quality = new Map(
    accept.split(",").map((part) => {
      const [type, ...params] = part.split(";").map((s) => s.trim().toLowerCase());
      const q = params.find((p) => p.startsWith("q="));
      const value = q ? Number.parseFloat(q.slice(2)) : 1;
      return [type, Number.isFinite(value) ? value : 0] as const;
    }),
  );
  const markdown = quality.get("text/markdown") ?? 0;
  return markdown > 0 && markdown >= (quality.get("text/html") ?? 0);
}
