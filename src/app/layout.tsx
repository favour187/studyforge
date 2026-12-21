import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SwRegister } from "@/components/sw-register";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://studyforge.xyz"),
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/icon-192.png" }],
  },
  title: {
    default: "StudyForge — Prepare together. Pass together.",
    template: "%s · StudyForge",
  },
  description:
    "CBT exam preparation for JAMB, WAEC, NECO, NABTEB, IJMB and JUPEB with live study rooms, shared whiteboards, an AI tutor and analytics that tell you what to study next.",
  openGraph: {
    title: "StudyForge — Prepare together. Pass together.",
    description:
      "Practice exams, study live with friends on a shared whiteboard, and get AI tutoring built for Nigerian examinations.",
    url: "https://studyforge.xyz",
    siteName: "StudyForge",
    locale: "en_NG",
    type: "website",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#4338CA",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body className="min-h-dvh antialiased">
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
