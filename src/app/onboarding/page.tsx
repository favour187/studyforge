import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { OnboardingFlow } from "@/components/onboarding";

export const metadata: Metadata = { title: "Set up your profile" };
export const runtime = "nodejs";

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/onboarding");
  if (user.onboarded) redirect("/dashboard");

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 py-8 sm:px-6 sm:py-14">
      <OnboardingFlow displayName={user.displayName} />
    </main>
  );
}
