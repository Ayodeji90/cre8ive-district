import Link from "next/link";

export function PublicFooter({ isHome = false }: { isHome?: boolean }) {
  const sectionHref = (section: string) => isHome ? `#${section}` : `/#${section}`;

  return (
    <footer className="border-t border-grey-200 px-5 py-8 sm:px-8 sm:py-10">
      <div className="mx-auto grid max-w-7xl gap-8 sm:grid-cols-[1fr_auto_auto] sm:items-start">
        <div>
          <Link href="/" className="text-base font-extrabold tracking-[-0.07em]" aria-label="Cre8ive District home">
            Cre<span className="text-orange">8</span>ive District
          </Link>
          <p className="mt-3 max-w-sm text-xs leading-5 text-grey-600">
            A guided business-building experience for founders in Nigeria and across Africa.
          </p>
        </div>
        <nav aria-label="Explore Cre8ive District" className="flex flex-col gap-2 text-xs text-grey-600">
          <span className="mb-1 font-bold text-charcoal">Explore</span>
          <Link href="/product/brand" className="hover:text-orange-hover">Brand identity</Link>
          <Link href="/product/websites" className="hover:text-orange-hover">Business websites</Link>
          <Link href="/product/approvals" className="hover:text-orange-hover">Founder control</Link>
          <Link href="/product/growth" className="hover:text-orange-hover">Growth roadmap</Link>
        </nav>
        <nav aria-label="Get started" className="flex flex-col gap-2 text-xs text-grey-600">
          <span className="mb-1 font-bold text-charcoal">Get started</span>
          <a href={sectionHref("idea-builder")} className="hover:text-orange-hover">Start with an idea</a>
          <a href={sectionHref("how-it-works")} className="hover:text-orange-hover">How it works</a>
          <a href={sectionHref("faq")} className="hover:text-orange-hover">Common questions</a>
          <a href={sectionHref("waitlist")} className="hover:text-orange-hover">Join the waitlist</a>
          <Link href="/sign-in?next=%2Fworkspace" className="hover:text-orange-hover">Log in</Link>
        </nav>
      </div>
      <div className="mx-auto mt-8 max-w-7xl border-t border-grey-200 pt-4 text-[11px] text-grey-500">
        © {new Date().getFullYear()} Cre8ive District
      </div>
    </footer>
  );
}
