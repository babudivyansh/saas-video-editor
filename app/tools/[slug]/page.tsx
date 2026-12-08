import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { buildBreadcrumbSchema, buildFaqPageSchema } from "@/app/blog/schema";
import { JsonLd } from "@/app/components/JsonLd";
import MarketingShell from "@/app/components/marketing/MarketingShell";
import PageHero from "@/app/components/marketing/PageHero";
import Section from "@/app/components/marketing/Section";
import { Button } from "@/app/components/ui/Button";
import FaqAccordion from "@/app/components/ui/FaqAccordion";
import { ALL_TOOLS, CATEGORY_LABELS, getToolBySlug } from "@/app/components/featureLinks";
import ToolImage from "@/app/components/marketing/ToolImage";
import ToolMock from "@/app/components/marketing/ToolMock";
import { hasSecondaryMotif } from "@/app/components/marketing/toolMotifs";
import SocialProof from "@/app/components/landing/SocialProof";
import FounderSection from "@/app/components/landing/FounderSection";
import CTABanner from "@/app/components/landing/CTABanner";
import { isFreeTool } from "@/lib/free-tools";
import { getToolContent } from "../content";
import { getToolImages } from "../toolImages";
import { AUTOPILOT } from "@/lib/campaigns/autopilot";

const SITE_URL = "https://clipiro.com";

export function generateStaticParams() {
  return ALL_TOOLS.map((tool) => ({ slug: tool.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const tool = getToolBySlug(slug);
  const content = getToolContent(slug);
  if (!tool || !content) return { title: "Tool not found" };

  return {
    title: content.metaTitle,
    description: content.metaDescription,
    alternates: { canonical: `/tools/${slug}` },
    openGraph: {
      title: content.metaTitle,
      description: content.metaDescription,
      url: `/tools/${slug}`,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: content.metaTitle,
      description: content.metaDescription,
    },
  };
}

export default async function ToolPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tool = getToolBySlug(slug);
  const content = getToolContent(slug);
  if (!tool || !content) notFound();

  const categoryLabel = CATEGORY_LABELS[tool.category];
  // The downloaders are free too but are filed under "video" in navigation,
  // so "free" is also read from the list the routes actually enforce.
  const isFree = tool.category === "free" || isFreeTool(slug);
  // A designed illustration wins over the generated motif when one exists.
  const artwork = getToolImages(slug);

  const schema = [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      // "Clipiro AutoClip" already carries the brand; prefixing it again gave "Clipiro Clipiro AutoClip".
      name: tool.title.startsWith("Clipiro") ? tool.title : `Clipiro ${tool.title}`,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Web",
      description: content.definition,
      url: `${SITE_URL}/tools/${slug}`,
      dateModified: content.updatedAt,
      // The @id ties this to the homepage's full Organization node; name and
      // url stay because a parser reading only this page cannot follow it.
      publisher: { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "Clipiro", url: SITE_URL },
      // Only tools with real artwork can fill this — schema.org needs an
      // absolute URL to a raster, which inline SVG cannot provide. Tools still
      // on a generated motif simply omit it rather than pointing at nothing.
      ...(artwork && {
        image: [artwork.primary, artwork.secondary]
          .filter((i) => i !== undefined)
          .map((i) => `${SITE_URL}${i.src}`),
      }),
      ...(isFree && {
        // INR, matching the homepage and the Razorpay plans.
        offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
      }),
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: content.h1,
      description: content.lede,
      step: content.steps.map((step, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: step.title,
        text: step.body,
      })),
    },
    buildFaqPageSchema(content.faqs),
    buildBreadcrumbSchema([
      { name: "Home", path: "/" },
      { name: "Tools", path: "/tools" },
      { name: tool.title, path: `/tools/${slug}` },
    ]),
  ];

  return (
    <MarketingShell>
      <JsonLd data={schema} />

      <PageHero
        // Both claims are already made on /pricing, so neither is a new
        // assertion we would have to stand behind.
        badge={slug === "autopilot" ? AUTOPILOT.badge : isFree ? "Free — no card required" : "3-day money-back guarantee"}
        eyebrow={categoryLabel}
        title={content.h1}
        // The definition goes first: it is the sentence an answer engine can
        // lift on its own ("Clipiro X is …"); the lede that follows is the pitch.
        lede={
          <>
            <span className="text-ink">{content.definition}</span> {content.lede}
          </>
        }
        sideMedia={artwork ? <ToolImage {...artwork.primary} priority /> : undefined}
        media={
          artwork ? (
            artwork.secondary && (
              <div className="mx-auto max-w-[68.75rem]">
                <ToolImage {...artwork.secondary} />
              </div>
            )
          ) : (
            <div className="mx-auto flex max-w-[68.75rem] flex-col gap-5">
              <ToolMock slug={slug} label={tool.title} />
              {hasSecondaryMotif(slug) && <ToolMock slug={slug} variant="secondary" label={tool.title} />}
            </div>
          )
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button href={tool.href} size="lg">
            {slug === "autopilot" ? AUTOPILOT.cta : isFree ? `Use ${tool.title} free` : `Try ${tool.title}`}
          </Button>
          <Button href="/pricing" variant="secondary" size="lg">
            See pricing
          </Button>
        </div>
        {isFree && (
          <p className="text-[13px] text-ink-soft">Free on every plan — no credits, no watermark.</p>
        )}
        {slug === "caption-studio" && (
          <Link href="/caption-templates" className="text-[13px] font-semibold text-brand hover:underline">
            Browse all caption templates →
          </Link>
        )}
        <p className="text-[12px] text-ink-soft">
          Updated{" "}
          <time dateTime={content.updatedAt}>
            {new Date(`${content.updatedAt}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
          </time>
        </p>
      </PageHero>

      {/* The tool's own steps, benefits and FAQs come first: they are what
          makes each of the 22 pages distinct. Reusing the homepage story here
          left the pages ~98% identical text — near-duplicates to a search
          engine, and nothing tool-specific for an answer engine to quote. */}
      <Section eyebrow="How it works" title="Three steps, start to finish">
        <ol className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3">
          {content.steps.map((step, i) => (
            <li key={step.title} className="flex h-full flex-col rounded-2xl border border-card-border bg-panel p-6">
              <span className="mb-4 inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand text-[13px] font-bold text-on-primary">
                {i + 1}
              </span>
              <h3 className="mb-2 text-[17px] font-semibold leading-[1.3] tracking-tight text-ink">{step.title}</h3>
              <p className="text-[14px] leading-[1.6] text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section className="border-t border-card-border" eyebrow="Why creators use it" title={`What ${tool.title} gives you`}>
        <ul className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3">
          {content.benefits.map((benefit) => (
            <li key={benefit.title} className="flex h-full flex-col rounded-2xl border border-card-border bg-panel p-6">
              <h3 className="mb-2 text-[17px] font-semibold leading-[1.3] tracking-tight text-ink">{benefit.title}</h3>
              <p className="text-[14px] leading-[1.6] text-ink-soft">{benefit.body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <SocialProof />
      <FounderSection />

      <Section className="border-t border-card-border" eyebrow="FAQs" title={`${tool.title} questions`}>
        <div className="max-w-[760px]">
          <FaqAccordion items={content.faqs} />
        </div>
      </Section>

      {slug === "autopilot" ? (
        <CTABanner
          {...AUTOPILOT.banner}
          signedInHref="/dashboard/auto-edit"
          signedInLabel={AUTOPILOT.cta}
        />
      ) : (
        <CTABanner />
      )}
    </MarketingShell>
  );
}
