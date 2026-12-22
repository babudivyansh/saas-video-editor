import { HOME_FAQS } from "@/app/components/landing/faqs";
import { HOW_IT_WORKS_STEPS, PILLAR_COPY } from "@/app/components/landing/content";
import { siteSummaryLines } from "@/lib/agent/site-summary";

// The homepage as Markdown. proxy.ts serves it at "/" to a client whose Accept
// header prefers text/markdown; it also has its own URL, /index.md.
export const dynamic = "force-static";

const BASE = "https://clipiro.com";

export function GET() {
  const lines = [
    ...siteSummaryLines(),
    "",
    "## What it does",
    "",
    ...Object.values(PILLAR_COPY).flatMap((p) => [`### ${p.title}`, "", p.description, "", ...p.bullets.map((b) => `- ${b}`), ""]),
    "## How it works",
    "",
    ...HOW_IT_WORKS_STEPS.map((s, i) => `${i + 1}. **${s.title}.** ${s.desc}`),
    "",
    "## Frequently asked questions",
    "",
    ...HOME_FAQS.flatMap((f) => [`### ${f.q}`, "", f.a, ""]),
    "## More",
    "",
    `- [Create a free account](${BASE}/register)`,
    `- [All tools](${BASE}/tools)`,
    `- [Pricing](${BASE}/pricing)`,
    `- [Help center](${BASE}/help)`,
    `- [About](${BASE}/about)`,
    `- [Contact](${BASE}/contact)`,
    `- [Full site map for AI](${BASE}/llms.txt)`,
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Vary: "Accept",
      // Same content as the homepage: credit that URL, not this one.
      Link: `<${BASE}/>; rel="canonical"`,
    },
  });
}
