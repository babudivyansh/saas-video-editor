import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social";
import SiteNavbar from "@/app/components/SiteNavbar";
import SiteFooter from "@/app/components/SiteFooter";
import { JsonLd } from "@/app/components/JsonLd";
import Breadcrumbs from "@/app/components/ui/Breadcrumbs";
import { Button } from "@/app/components/ui/Button";
import { ReviewsPageClient } from "@/app/components/reviews/ReviewsPageClient";
import { getReviewSummary, listPublishedReviews } from "@/lib/reviews/queries";
import { REVIEWS_FAQS } from "@/app/reviews/faqs";
import { buildSoftwareApplicationWithReviewsSchema, buildReviewsFaqSchema } from "@/app/reviews/schema";
import { buildBreadcrumbSchema } from "@/app/blog/schema";
import HeroGlow from "@/app/components/marketing/HeroGlow";

// Ratings don't need to be real-time — an hourly refresh keeps SEO data
// (and first paint) real without hitting Postgres on every request.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: { absolute: "Clipiro Reviews: What Creators Say" },
  description: "See what creators are saying about Clipiro — real, verified reviews from people turning long videos into viral clips.",
  alternates: { canonical: "/reviews" },
  ...socialMetadata({
    title: "Clipiro Reviews",
    description: "Real, verified reviews from Clipiro creators.",
    path: "/reviews",
  }),
};

export default async function ReviewsPage() {
  const [summary, { items, nextCursor }] = await Promise.all([
    getReviewSummary(),
    listPublishedReviews({ sort: "recent", limit: 20 }),
  ]);

  const topReviews = items.slice(0, 10);
  const softwareAppSchema = buildSoftwareApplicationWithReviewsSchema(summary, topReviews);
  const faqSchema = buildReviewsFaqSchema(REVIEWS_FAQS);
  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: "Home", path: "/" },
    { name: "Reviews", path: "/reviews" },
  ]);

  return (
    <div className="min-h-screen bg-bg text-fg font-sans">
      <JsonLd data={softwareAppSchema} />
      <JsonLd data={faqSchema} />
      <JsonLd data={breadcrumbSchema} />
      <SiteNavbar solid />
      <main>
        <section className="relative isolate overflow-hidden">
          <HeroGlow />
          <div className="mx-auto w-full max-w-[80rem] px-4 md:px-10 py-16 text-center lg:pt-20">
            <div className="flex justify-center">
              <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Reviews" }]} />
            </div>
            <span className="mt-4 block text-xs font-bold uppercase tracking-widest text-brand">Reviews</span>
            <h1 className="mx-auto mt-3 max-w-3xl text-4xl font-extrabold leading-tight text-fg md:text-6xl">
              What creators say about Clipiro
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-fg-muted">
              Real, verified reviews from people using Clipiro to turn long videos into viral clips.
            </p>
            <div className="mt-6">
              <Button href="/dashboard?prompt=1" variant="primary" size="lg">Write a review</Button>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-[80rem] px-4 md:px-10 py-14">
          <ReviewsPageClient initialItems={items} initialSummary={summary} initialNextCursor={nextCursor} />
        </section>

        <section className="mx-auto w-full max-w-3xl px-4 py-16 md:px-12">
          <h2 className="text-3xl font-extrabold text-fg text-center mb-10">Frequently asked questions</h2>
          <div className="space-y-3">
            {REVIEWS_FAQS.map((faq) => (
              <div key={faq.question} className="bg-panel border border-line rounded-xl p-6">
                <p className="font-semibold text-fg text-sm">{faq.question}</p>
                <p className="text-sm text-fg-muted leading-relaxed mt-2">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
