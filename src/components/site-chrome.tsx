import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MobileNav, MARKETING_LINKS } from "@/components/mobile-nav";
import { readSessionToken } from "@/lib/auth";

/**
 * Header actions for marketing pages. Signed-in visitors get a Dashboard link
 * instead of Log in / Start free. Only the session cookie's presence is checked
 * (no database read), so the page stays cheap; an expired cookie just leads to
 * the dashboard's own login redirect.
 */
export async function HeaderActions() {
  const signedIn = Boolean(await readSessionToken());
  return (
    <>
      <MobileNav links={MARKETING_LINKS} signedIn={signedIn} />
      {signedIn ? (
        <Link href="/dashboard" className="btn btn-primary">
          Dashboard <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        <>
          <Link href="/login" className="btn btn-ghost hidden sm:inline-flex">Log in</Link>
          <Link href="/register" className="btn btn-primary">
            Start free <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </>
      )}
    </>
  );
}

/** Shared public-site chrome: header and footer for marketing pages. */
export function SiteHeader() {
  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-control focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="StudyForge home" className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-sm font-bold text-white">S</span>
            <span className="text-lg font-bold tracking-tight">StudyForge</span>
          </Link>
          <nav className="hidden items-center gap-7 text-sm font-medium text-ink-muted md:flex" aria-label="Primary">
            <a href="/#features" className="transition-colors hover:text-ink">Features</a>
            <Link href="/classrooms" className="transition-colors hover:text-ink">AI classrooms</Link>
            <Link href="/past-questions" className="transition-colors hover:text-ink">Past questions</Link>
            <Link href="/library" className="transition-colors hover:text-ink">Library</Link>
            <Link href="/help" className="transition-colors hover:text-ink">Help</Link>
          </nav>
          <div className="flex items-center gap-2">
            <HeaderActions />
          </div>
        </div>
      </header>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>© {new Date().getFullYear()} StudyForge. All rights reserved.</p>
        <p>
          <a href="mailto:support@studyforge.xyz" className="hover:text-ink">support@studyforge.xyz</a>
          · <Link href="/past-questions" className="hover:text-ink">Past questions</Link>
        </p>
      </div>
    </footer>
  );
}
