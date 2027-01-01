import type { LegalDocMeta } from "./types";

/**
 * The registry of legal documents, in the order the hub lists them.
 *
 * Both /legal and each document's own header read from here, so a card's
 * summary and dates cannot drift from the page it links to. Adding a document
 * means adding a route that spreads its entry and listing it here — the hub
 * and the footer pick it up automatically.
 */
export const LEGAL_DOCS: LegalDocMeta[] = [
  {
    slug: "/terms",
    title: "Terms of Service",
    description:
      "The rules that govern your use of Clipiro, including acceptable use, intellectual property, and your rights.",
    effective: "2026-06-14",
    // 2026-09-27: Clip Minutes (Auto Clips) alongside credits.
    // 2026-11-10: AI photo editing listed among the services.
    // 2027-01-01: Video Studio (AI video), its label and its refunds.
    updated: "2027-01-01",
  },
  {
    slug: "/privacy",
    title: "Privacy Policy",
    description: "How we collect, use, and protect your personal information when you use Clipiro.",
    effective: "2026-06-28",
    // 2026-10-12: YouTube posting (youtube.upload) described, the Android app's
    // data, voice cloning at ElevenLabs, and a link to account deletion.
    // 2026-11-10: AI Photo Editor — what is sent to Gemini and fal.ai.
    // 2026-12-19: Meta Pixel + Conversions API for ad measurement.
    // 2027-01-01: Video Studio: what is sent to fal.ai, Gemini, ElevenLabs and AWS.
    updated: "2027-01-01",
  },
  {
    // A public page Google Play requires: how to delete an account without
    // the app (mobile Phase 15, docs/mobile/RELEASE.md B2).
    slug: "/delete-account",
    title: "Delete Your Account",
    description: "How to delete your Clipiro account and data, in the app, on the web, or by email.",
    effective: "2026-10-12",
    updated: "2026-10-12",
  },
  {
    slug: "/refund",
    title: "Refund Policy",
    description: "How refunds, cancellations and renewals work for Clipiro subscriptions, minute packs and credit packs.",
    effective: "2026-06-14",
    // 2026-09-26: money-back window 48 hours -> 3 days.
    // 2026-09-27: Clip Minutes and minute packs covered on the same terms as credits.
    // 2026-10-30: rewritten for subscriptions (the page still said there were
    // none), refunds ending the plan, plan-switch credit, yearly renewal
    // approval and chargebacks.
    updated: "2026-10-30",
  },
  {
    slug: "/affiliate-tos",
    title: "Affiliate Terms of Service",
    description:
      "The terms for the Clipiro affiliate program, including commissions, payouts, and prohibited activities.",
    effective: "2026-06-14",
    updated: "2026-06-14",
  },
  {
    slug: "/cookies",
    title: "Cookies Policy",
    description: "What cookies we set, why we set them, and how to change your preferences.",
    effective: "2026-06-28",
    // 2026-11-07: Meta Pixel cookies (_fbp, _fbc, meta_evt) under Marketing.
    updated: "2026-11-07",
  },
];

/**
 * Throws rather than returning undefined: every caller is a route that cannot
 * render without its entry, so a missing slug should fail the build, not
 * degrade into a page with a blank header.
 */
export function getLegalDoc(slug: string): LegalDocMeta {
  const doc = LEGAL_DOCS.find((d) => d.slug === slug);
  if (!doc) throw new Error(`No legal document registered for "${slug}" — add it to app/legal/documents.ts`);
  return doc;
}
