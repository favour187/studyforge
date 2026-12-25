import Link from "next/link";
import { ArrowRight, Mail, MessageCircle, ShieldCheck, Sparkles } from "lucide-react";
import { MobileNav, MARKETING_LINKS } from "@/components/mobile-nav";

export const metadata = {
  title: "Help & support · StudyForge",
  description: "How to use StudyForge — CBT practice, study rooms, the whiteboard, the AI tutor — and how to reach us.",
};

const FAQS: { q: string; a: string }[] = [
  {
    q: "How do I start practising?",
    a: "Create a free account, pick your examination (JAMB, WAEC, NECO, NABTEB, IJMB, JUPEB or Post-UTME) and start a CBT session. The simulator times you, lets you flag questions for review, and marks everything the moment you submit — with a subject-by-subject breakdown.",
  },
  {
    q: "How do study rooms work?",
    a: "Create a room and share its code with your friends. Everything is live: chat, the shared whiteboard, and the question the class is focusing on. Public rooms let anyone read and chat; to draw on the board you ask the host, who approves with one tap.",
  },
  {
    q: "Does the whiteboard save our work?",
    a: "Yes — every stroke, text box and erasure is saved the moment it happens and reappears for everyone who opens the room, even days later. Use the maths buttons for symbols like ², √, π and ½ while typing.",
  },
  {
    q: "What can the AI do?",
    a: "The AI tutor explains questions step by step — hint first, then the full working, using the Nigerian curriculum and WAEC/JAMB conventions. In a study room, anyone can tap “AI recap of this class” and StudyForge AI posts a summary of what the class covered, the key formulas, and what to practise next. If a teacher goes quiet for a few days, the AI also posts a gentle follow-up so the class keeps moving.",
  },
  {
    q: "I forgot my password.",
    a: "Tap “Forgot password?” on the login page and we will email you a reset link that works for 30 minutes. If it does not arrive within a few minutes, check your spam folder — then contact support below and we will help.",
  },
  {
    q: "Is StudyForge free?",
    a: "Yes — every feature on the site today is free for students.",
  },
];

export default function HelpPage() {
  return (
    <div className="min-h-dvh bg-canvas">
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
          <div className="flex items-center gap-2">
            <MobileNav links={MARKETING_LINKS} />
            <Link href="/login" className="btn btn-ghost hidden sm:inline-flex">
              Log in
            </Link>
            <Link href="/register" className="btn btn-primary">
              Start free
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      </header>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: FAQS.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }) }}
      />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight">Help &amp; support</h1>
        <p className="mt-2 text-ink-muted">
      Everything you need to get the best out of StudyForge — and how to reach a human when you need one.
        </p>

        <div className="mt-10 space-y-3">
          {FAQS.map((f) => (
            <details key={f.q} className="group rounded-card border border-line bg-surface">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 text-sm font-semibold">
                {f.q}
                <span className="text-ink-faint transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="px-4 pb-4 text-sm leading-relaxed text-ink-muted">{f.a}</p>
            </details>
          ))}
        </div>

        <section className="mt-12 rounded-card border border-line bg-surface p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <MessageCircle className="h-5 w-5 text-primary" aria-hidden />
            Contact us
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            Real humans read every message — usually replying within a day.
          </p>
          <ul className="mt-4 space-y-3 text-sm">
            <li className="flex items-start gap-3">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>
                <strong>Help with your account or anything broken:</strong>{" "}
                <a href="mailto:support@studyforge.xyz" className="font-medium text-primary hover:underline">support@studyforge.xyz</a>
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>
                <strong>General questions, partnerships, feedback:</strong>{" "}
                <a href="mailto:hello@studyforge.xyz" className="font-medium text-primary hover:underline">hello@studyforge.xyz</a>
              </span>
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>
                <strong>Found a security issue?</strong> Please report it privately:{" "}
                <a href="mailto:security@studyforge.xyz" className="font-medium text-primary hover:underline">security@studyforge.xyz</a>
              </span>
            </li>
          </ul>
        </section>

        <section className="mt-6 flex items-start gap-3 rounded-card border border-primary/25 bg-primary-soft p-5">
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          <p className="text-sm leading-relaxed">
            <strong>Tip:</strong> inside a study room, tap <strong>“AI recap of this class”</strong> any time —
            StudyForge AI reads the chat and the board and writes a summary with the key formulas and your next steps.
          </p>
        </section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-3xl flex-col gap-2 px-4 py-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} StudyForge. All rights reserved.</p>
          <p>
            <a href="mailto:support@studyforge.xyz" className="hover:text-ink">support@studyforge.xyz</a>
          </p>
        </div>
      </footer>
    </div>
  );
}
