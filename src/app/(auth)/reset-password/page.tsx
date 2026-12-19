import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth-forms";
import { getCurrentUser } from "@/lib/auth";
import Link from "next/link";

export const metadata: Metadata = { title: "Set a new password" };
export const runtime = "nodejs";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  // A signed-in user resetting from another tab should not be bounced.
  const user = await getCurrentUser();

  return (
    <main className="mx-auto min-h-dvh max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      {token ? (
        <Suspense>
          <ResetPasswordForm token={token} />
        </Suspense>
      ) : (
        <div className="mx-auto max-w-md rounded-card border border-line bg-surface p-6 text-center">
          <h1 className="text-lg font-semibold">This link is incomplete</h1>
          <p className="mt-2 text-sm text-ink-muted">
            The reset link is missing its token. Open the link from your email again, or request a
            fresh one.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <Link href="/forgot-password" className="btn btn-primary">
              Request a new link
            </Link>
            {user ? (
              <Link href="/dashboard" className="btn btn-ghost">
                Back to dashboard
              </Link>
            ) : (
              <Link href="/login" className="btn btn-ghost">
                Back to log in
              </Link>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
