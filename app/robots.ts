import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Pages also carry their own noindex; a disallow alone doesn't stop a
      // linked URL being indexed, it only stops the crawl.
      disallow: ["/dashboard/", "/api/", "/admin/", "/report/", "/login", "/register", "/reset-password", "/change-email-confirm"],
      // contentsignals.org: search engines may index the site and AI
      // assistants may read it to answer a question (what /llms.txt is for),
      // but it may not be used to train models. A stated preference, like the
      // rest of this file; it blocks nothing by itself.
      other: { "Content-Signal": "search=yes, ai-input=yes, ai-train=no" },
    },
    sitemap: "https://clipiro.com/sitemap.xml",
  };
}
