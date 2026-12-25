import { MarketingFrame } from "@/components/marketing-frame";

export const dynamic = "force-dynamic";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return <MarketingFrame>{children}</MarketingFrame>;
}
