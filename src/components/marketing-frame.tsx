import * as React from "react";
import { getCurrentUser } from "@/lib/auth";
import { AppShell, type ShellUser } from "@/components/app-shell";

/**
 * Public pages for signed-in users.
 *
 * A signed-in, onboarded user who opens a public page (Library, Past questions,
 * AI classrooms, Help, Home) keeps the app chrome — the same top bar, sidebar
 * and bottom tabs as the rest of the app — instead of the marketing header.
 * Signed-out visitors (and users who have not finished onboarding) see the
 * public header and footer as before.
 *
 * Cost: one session lookup per request for signed-in users only. Signed-out
 * visitors never touch the database here.
 */
export async function appViewer(): Promise<ShellUser | null> {
  const user = await getCurrentUser();
  if (!user || !user.onboarded) return null;
  return {
    id: user.id,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    examTrack: user.examTrack,
  };
}

/** Wraps every marketing page: app shell for app users, plain page otherwise. */
export async function MarketingFrame({ children }: { children: React.ReactNode }) {
  const viewer = await appViewer();
  if (viewer) return <AppShell user={viewer}>{children}</AppShell>;
  return <>{children}</>;
}

/** Renders its children only for signed-in app users (e.g. a Dashboard link). */
export async function SignedInOnly({ children }: { children: React.ReactNode }) {
  if (await appViewer()) return <>{children}</>;
  return null;
}

/** Renders its children only for signed-out visitors (public header/footer). */
export async function PublicOnly({ children }: { children: React.ReactNode }) {
  if (await appViewer()) return null;
  return <>{children}</>;
}

/**
 * The page's main landmark. Signed-out: a real <main id="main-content">.
 * Signed-in: the app shell already renders <main>, so this becomes a plain div
 * (keeps exactly one <main> and one #main-content on the page).
 */
export async function PageMain({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  if (await appViewer()) return <div className={className}>{children}</div>;
  return (
    <main id="main-content" className={className}>
      {children}
    </main>
  );
}
