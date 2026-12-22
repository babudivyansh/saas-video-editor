import { BLOG_POSTS } from "@/app/blog/posts";
import { ALL_TOOLS, CATEGORY_LABELS } from "@/app/components/featureLinks";
import { HOME_FAQS } from "@/app/components/landing/faqs";
import { HELP_ARTICLES } from "@/app/help/articles";
import { getToolContent } from "@/app/tools/content";
import { GTA6_CONTENT } from "@/app/gta-6-clip-maker/content";
import { COMPETITORS } from "@/app/compare/data";
import { CAPTION_FAMILIES, CAPTION_TEMPLATES } from "@clipiro/shared/caption-templates";
import { siteSummaryLines } from "@/lib/agent/site-summary";

// /llms.txt (llmstxt.org): a plain-Markdown map of the public site for AI
// answer engines. Built from the same registries as the sitemap and the tool
// pages, so a new tool, help article or post shows up here without an edit.
// Plan prices are deliberately left to /pricing — they are DB rows, and a
// stale number quoted by an assistant is worse than a link.
export const dynamic = "force-static";

const BASE = "https://clipiro.com";

export function GET() {
  const tools = ALL_TOOLS.map((tool) => {
    const content = getToolContent(tool.slug);
    const label = CATEGORY_LABELS[tool.category];
    return `- [${tool.title}](${BASE}/tools/${tool.slug}): ${content?.metaDescription ?? tool.desc} (${label})`;
  });

  const lines = [
    ...siteSummaryLines(),
    "",
    "## Tools",
    "",
    ...tools,
    "",
    "## Use cases",
    "",
    `- [GTA 6 clip maker](${BASE}/gta-6-clip-maker): ${GTA6_CONTENT.metaDescription}`,
    "",
    "## Frequently asked questions",
    "",
    ...HOME_FAQS.map((f) => `- **${f.q}** ${f.a}`),
    "",
    "## Caption templates",
    "",
    `- [All ${CAPTION_TEMPLATES.length} caption templates](${BASE}/caption-templates): every template, previewed live`,
    ...CAPTION_FAMILIES.filter((f) => CAPTION_TEMPLATES.some((t) => t.family === f.id)).map(
      (f) => `- [${f.name}](${BASE}/caption-templates/${f.id}): ${f.description}`,
    ),
    "",
    "## Comparisons",
    "",
    ...COMPETITORS.map((c) => `- [${c.name} vs Clipiro](${BASE}/compare/${c.slug}): ${c.summary}`),
    "",
    "## Help",
    "",
    ...HELP_ARTICLES.map((a) => `- [${a.title}](${BASE}/help/${a.slug}): ${a.metaDescription}`),
    "",
    "## Blog",
    "",
    ...BLOG_POSTS.map((p) => `- [${p.title}](${BASE}/blog/${p.slug}): ${p.metaDescription}`),
    "",
    "## Company",
    "",
    `- [About](${BASE}/about)`,
    `- [Pricing](${BASE}/pricing)`,
    `- [Customer reviews](${BASE}/reviews)`,
    `- [Contact](${BASE}/contact)`,
    `- [Legal](${BASE}/legal)`,
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
