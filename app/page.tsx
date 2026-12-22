import { JsonLd } from "@/app/components/JsonLd";
import SiteNavbar from "@/app/components/SiteNavbar";
import SiteFooter from "@/app/components/SiteFooter";
import Hero from "@/app/components/landing/Hero";
import LaunchHeroBanner from "@/app/components/campaign/LaunchHeroBanner";
import { HolidayHeroBanner } from "@/app/components/campaign/HolidayDecor";
import SocialProof from "@/app/components/landing/SocialProof";
import AutopilotTeaser from "@/app/components/landing/AutopilotTeaser";
import Features from "@/app/components/landing/Features";
import HowItWorks from "@/app/components/landing/HowItWorks";
import FounderSection from "@/app/components/landing/FounderSection";
import FAQ from "@/app/components/landing/FAQ";
import { HOME_FAQS } from "@/app/components/landing/faqs";
import CTABanner from "@/app/components/landing/CTABanner";
import TestimonialWall from "@/app/components/landing/TestimonialWall";
import { getReviewSummary, listPublishedReviews } from "@/lib/reviews/queries";
import { buildAggregateRatingSchema, MINIMUM_REVIEWS_FOR_SCHEMA } from "@/app/reviews/schema";
import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social";
import { buildFounderNode, buildOrganizationNode } from "@/lib/seo/organization";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  ...socialMetadata({
    title: "Clipiro — Create Viral Shorts From Long Videos in Seconds",
    description: "Transform long videos into engaging short-form content with AI clipping, captions, and social media optimization.",
    path: "/",
  }),
};

// Ratings are read at request time (ISR-cached) so the homepage's
// aggregateRating stays real without adding a client round-trip.
export const revalidate = 3600;

export default async function HomePage() {
  const reviewSummary = await getReviewSummary();
  const aggregateRating = buildAggregateRatingSchema(reviewSummary);

  // Testimonial wall has its own, stricter gate on top of the review-count
  // threshold above: even once there are enough reviews overall, only show
  // the wall once at least one of them is a positive, substantive quote —
  // never render a sparse or empty-looking grid.
  const testimonials =
    reviewSummary.count >= MINIMUM_REVIEWS_FOR_SCHEMA
      ? (await listPublishedReviews({ sort: "helpful", limit: 12 })).items
          .filter((r) => r.rating >= 4 && r.body.trim().length >= 40)
          .slice(0, 6)
      : [];

  // JSON-LD structured data for richer search results.
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildOrganizationNode(),
      buildFounderNode(),
      {
        "@type": "WebSite",
        "@id": "https://clipiro.com/#website",
        name: "Clipiro",
        url: "https://clipiro.com",
        publisher: { "@id": "https://clipiro.com/#organization" },
      },
      {
        "@type": "SoftwareApplication",
        name: "Clipiro",
        url: "https://clipiro.com",
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Web",
        publisher: { "@id": "https://clipiro.com/#organization" },
        offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        ...(aggregateRating ? { aggregateRating } : {}),
      },
      {
        // The product tour film, opened from the hero (components/landing/hero/HeroTour.tsx).
        "@type": "VideoObject",
        name: "Clipiro product film",
        description: "A tour of Clipiro: AutoClip turning a long video into captioned shorts, plus the AI tools, editor and exports.",
        thumbnailUrl: "https://clipiro.com/hero/launch-film-poster.jpg",
        contentUrl: "https://clipiro.com/hero/launch-film.mp4",
        uploadDate: "2026-10-23",
        duration: "PT1M48S",
      },
      {
        "@type": "FAQPage",
        // Built from the same array the visible FAQ renders, so the two can't drift.
        mainEntity: HOME_FAQS.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <div className="min-h-screen bg-bg text-fg font-sans">
        <SiteNavbar />
        <main>
          {/* Diwali 2026 launch banner — renders nothing after 15 Nov. */}
          <LaunchHeroBanner />
          {/* Christmas (23–26 Dec) and New Year (27 Dec – 5 Jan) sale banner — nothing outside them. */}
          <HolidayHeroBanner />
          <Hero reviewSummary={reviewSummary} />
          <SocialProof />
          {/* Clipiro Autopilot (Auto Edit): "Coming soon" until launch, then "New". */}
          <AutopilotTeaser />
          {testimonials.length > 0 && <TestimonialWall summary={reviewSummary} reviews={testimonials} />}
          <Features />
          <HowItWorks />
          <FounderSection />
          <FAQ />
          <CTABanner />
        </main>
        <SiteFooter />
      </div>
    </>
  );
}
