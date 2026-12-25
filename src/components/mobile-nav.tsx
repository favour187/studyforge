"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

export type MobileNavLink = { label: string; href: string };

/**
 * Accessible mobile menu for the public/marketing site.
 *
 * The desktop primary nav is hidden below `md`, so on a phone a marketing page
 * (Library, Classrooms, Past Questions, Help) only shows the logo and the
 * "Start free" button — there is no way to jump between sections. This restores
 * that navigation behind a hamburger.
 *
 * Accessibility: Esc closes, focus moves into the panel on open, focus is
 * trapped while open, focus returns to the trigger on close, and the page
 * scroll is locked while the menu is open.
 */
export function MobileNav({
  links,
  loginHref = "/login",
  registerHref = "/register",
  signedIn = false,
}: {
  links: MobileNavLink[];
  loginHref?: string;
  registerHref?: string;
  signedIn?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuId = React.useId();

  React.useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusFirst = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLElement>("a[href], button")?.focus();
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const items = panelRef.current?.querySelectorAll<HTMLElement>(
        "a[href], button:not([disabled])",
      );
      if (!items || items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(focusFirst);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Return focus to the trigger only when the menu closes — never on mount,
  // otherwise the hamburger would steal focus from the page/skip-link on load.
  const wasOpen = React.useRef(false);
  React.useEffect(() => {
    if (wasOpen.current && !open) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        ref={buttonRef}
        type="button"
        className="rounded-lg p-2 text-ink-muted transition-colors hover:bg-surface hover:text-ink"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50"
          role="dialog"
          aria-modal="true"
          aria-label="Site menu"
        >
          <div
            className="absolute inset-0 bg-dark/45 backdrop-blur-[2px]"
            aria-hidden
            onClick={() => setOpen(false)}
          />
          <div
            ref={panelRef}
            id={menuId}
            className="absolute inset-x-0 top-0 max-h-[85vh] overflow-y-auto border-b border-line bg-surface shadow-pop"
          >
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              <span className="text-base font-semibold">Menu</span>
              <button
                type="button"
                className="rounded-lg p-2 text-ink-muted transition-colors hover:bg-canvas"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="px-3 pb-5 pt-3" aria-label="Mobile">
              <ul className="space-y-1">
                {links.map((l) => (
                  <li key={`${l.href}-${l.label}`}>
                    <Link
                      href={l.href}
                      className="block rounded-[9px] px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
                      onClick={() => setOpen(false)}
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                {signedIn ? (
                  <Link
                    href="/dashboard"
                    className="btn btn-primary justify-center"
                    onClick={() => setOpen(false)}
                  >
                    Go to dashboard
                  </Link>
                ) : (
                  <>
                    <Link
                      href={loginHref}
                      className="btn btn-ghost justify-center"
                      onClick={() => setOpen(false)}
                    >
                      Log in
                    </Link>
                    <Link
                      href={registerHref}
                      className="btn btn-primary justify-center"
                      onClick={() => setOpen(false)}
                    >
                      Start free
                    </Link>
                  </>
                )}
              </div>
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}

export const MARKETING_LINKS: MobileNavLink[] = [
  { label: "Features", href: "/#features" },
  { label: "AI classrooms", href: "/classrooms" },
  { label: "Past questions", href: "/past-questions" },
  { label: "Library", href: "/library" },
  { label: "Help", href: "/help" },
];
