import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AppShell, type ShellUser } from "@/components/app-shell";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.onboarded) redirect("/onboarding");

  const shellUser: ShellUser = {
    id: user.id,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    examTrack: user.examTrack,
  };

  return <AppShell user={shellUser}>{children}</AppShell>;
}
