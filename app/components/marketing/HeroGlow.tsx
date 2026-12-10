/**
 * The emerald lighting behind a page's opening section: two slow-drifting
 * blobs in the top corners, and (with `rise`) a wide glow coming up from the
 * bottom edge. The home hero is the reference; every marketing hero uses this
 * so the pages are lit the same way.
 *
 * The parent must be `relative isolate overflow-hidden`. `isolate` matters:
 * the glow sits at `-z-10`, and without its own stacking context it paints
 * underneath the page wrapper's `bg-bg` and is never seen.
 *
 * Without `rise` the glow is masked out toward the bottom: a short hero
 * (contact, legal: ~310px) is shallower than the blobs, and the section's
 * clip would otherwise cut them off in a hard line at its bottom edge.
 *
 * `rise` belongs to heroes with something tall at the bottom (home's carousel)
 * that the light can come up behind. Under a text-only hero it would stop
 * dead at the section edge and read as a band, so it is off by default.
 * Lime stays out of it: lime is the CTA's colour.
 */
export default function HeroGlow({ rise = false }: { rise?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 -z-10 ${
        rise ? "" : "[mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
      }`}
    >
      <div className="clipiro-blob absolute -top-24 -left-20 h-[420px] w-[420px] rounded-full bg-emerald-brand/20 blur-3xl" />
      <div
        className="clipiro-blob absolute top-10 right-0 h-[360px] w-[360px] rounded-full bg-emerald-bright/12 blur-3xl"
        style={{ animationDelay: "4s" }}
      />
      {rise && (
        <div className="absolute inset-x-0 bottom-0 h-[520px] bg-[radial-gradient(900px_420px_at_50%_100%,var(--glow-hero),transparent_70%)]" />
      )}
    </div>
  );
}
