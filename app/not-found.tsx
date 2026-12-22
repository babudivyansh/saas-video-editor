import Link from "next/link";
import Image from "next/image";
import SiteNavbar from "@/app/components/SiteNavbar";
import SiteFooter from "@/app/components/SiteFooter";
import NotFoundSecondaryLink from "@/app/components/NotFoundSecondaryLink";
import HolidayNotFound from "@/app/components/campaign/HolidayNotFound";

// Wrapped in the marketing navbar and footer so a dead link still leaves the
// visitor somewhere they can navigate from. No request APIs in here
// (cookies(), headers()): the root not-found is part of every route's tree,
// so one dynamic read makes the whole site dynamic — see NotFoundSecondaryLink.
export default function NotFound() {
  return (
    <>
      <SiteNavbar />
      <HolidayNotFound>
      <main className="min-h-[70vh] bg-bg text-fg flex flex-col items-center justify-center px-4 py-20">
        <div className="flex flex-col items-center text-center max-w-md">
          <Image src="/icon.png" alt="" width={48} height={48} className="rounded-xl" />
          <p className="mt-6 text-7xl font-black text-surface-3 select-none" aria-hidden="true">404</p>
          <h1 className="mt-2 text-2xl font-bold text-fg">Page not found</h1>
          <p className="mt-3 text-fg-muted text-sm leading-relaxed">
            The page you&apos;re looking for doesn&apos;t exist or has been moved.
          </p>
          <div className="mt-8 flex gap-3">
            <Link
              href="/"
              className="px-5 py-2.5 rounded-full bg-brand hover:bg-primary-hover text-on-primary text-sm font-semibold transition-colors"
            >
              Go home
            </Link>
            <NotFoundSecondaryLink />
          </div>
        </div>
      </main>
      </HolidayNotFound>
      <SiteFooter />
    </>
  );
}
