import Link from "next/link";
import {
  ArrowRight,
  Users,
  PenTool,
  Bot,
  BarChart3,
  CalendarCheck,
  MessagesSquare,
  ShieldCheck,
  Zap,
  Globe,
  CheckCircle2,
} from "lucide-react";

import { HeaderActions } from "@/components/site-chrome";
import { PageMain, PublicOnly, SignedInOnly } from "@/components/marketing-frame";

const EXAMS = [
  { slug: "jamb", name: "JAMB / UTME", note: "4 subjects · 2 hours" },
  { slug: "waec", name: "WAEC", note: "9 subjects · full papers" },
  { slug: "neco", name: "NECO", note: "Past questions & theory" },
  { slug: "nabteb", name: "NABTEB", note: "Trade & general subjects" },
  { slug: "ijmb", name: "IJMB", note: "A-level preparation" },
  { slug: "jupeb", name: "JUPEB", note: "Direct-entry prep" },
  { slug: "post-utme", name: "Post-UTME", note: "School-specific drills" },
];

const FEATURES = [
  {
    icon: Zap,
    title: "Real CBT simulator",
    body: "Timed examinations that behave like the real thing — question navigation, review flags, automatic marking and instant subject-by-subject breakdown.",
    tone: "primary",
  },
  {
    icon: Users,
    title: "Live study rooms",
    body: "Create a private room, drop the code to your friends, and work through questions together in real time. No refreshing, no lost messages.",
    tone: "secondary",
  },
  {
    icon: PenTool,
    title: "Shared whiteboard",
    body: "Draw, write, add shapes, arrows and maths together on one board that saves itself. Everyone sees every stroke the moment it happens.",
    tone: "accent",
  },
  {
    icon: Bot,
    title: "AI tutor that explains",
    body: "Breaks hard questions into steps, gives hints instead of answers, and adapts to your level — powered by fast, free-tier Groq models.",
    tone: "secondary",
  },
  {
    icon: BarChart3,
    title: "Analytics with a point",
    body: "Topic-level accuracy, time trends, strengths and weaknesses, and a clear recommendation for what to study next. No vanity charts.",
    tone: "primary",
  },
  {
    icon: CalendarCheck,
    title: "Planner that keeps you honest",
    body: "Build a timetable, set daily goals, track focus sessions and get reminders so the plan survives contact with real life.",
    tone: "accent",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Pick your examination",
    body: "Tell StudyForge what you're writing — JAMB, WAEC, NECO and more — and the subjects you're taking.",
  },
  {
    n: "02",
    title: "Practise, then collaborate",
    body: "Run timed CBTs alone, or open a room and solve tough questions with your friends on the shared board.",
  },
  {
    n: "03",
    title: "Close your gaps",
    body: "Analytics and the AI tutor show exactly which topics are costing you marks, then drill them until they aren't.",
  },
];

const STATS = [
  { value: "7+", label: "examination tracks" },
  { value: "<3s", label: "to start a practice set" },
  { value: "24/7", label: "AI tutor availability" },
  { value: "100%", label: "offline-tolerant UI" },
];

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-primary text-white shadow-[0_2px_8px_-2px_rgba(67,56,202,0.7)]">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            d="M12 3 3 7.5 12 12l9-4.5L12 3Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M6 10v4.5c0 1.5 2.7 3 6 3s6-1.5 6-3V10"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path d="M21 7.5v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      {!compact && (
        <span className="text-[1.0625rem] font-semibold tracking-tight text-ink">
          Study<span className="text-primary">Forge</span>
        </span>
      )}
    </span>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-control focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      {/* ------------------------------------------------------------ header */}
      <PublicOnly>
        <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="StudyForge home">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-7 text-sm font-medium text-ink-muted md:flex" aria-label="Primary">
            <a href="#features" className="transition-colors hover:text-ink">
              Features
            </a>
            <a href="#exams" className="transition-colors hover:text-ink">
              Examinations
            </a>
            <a href="#how" className="transition-colors hover:text-ink">
              How it works
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <HeaderActions />
          </div>
        </div>
      </header>
      </PublicOnly>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "StudyForge",
          url: "https://studyforge.xyz",
          description: "Free exam preparation for Nigerian students — JAMB, WAEC, NECO, NABTEB, IJMB, JUPEB and Post-UTME past questions, a real CBT simulator, live study rooms, a shared whiteboard and an AI tutor.",
          inLanguage: "en-NG",
        }) }}
      />
      <PageMain>
        {/* ---------------------------------------------------------- hero */}
        <section className="relative overflow-hidden">
          {/* restrained decorative field — no heavy gradients */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-[520px] opacity-[0.55]"
            style={{
              background:
                "radial-gradient(60% 55% at 18% 0%, rgba(67,56,202,0.14), transparent 70%), radial-gradient(50% 50% at 88% 6%, rgba(124,58,237,0.12), transparent 70%), radial-gradient(40% 40% at 60% 0%, rgba(6,182,212,0.10), transparent 70%)",
            }}
          />
          <div className="relative mx-auto max-w-6xl px-4 pt-14 pb-16 sm:px-6 sm:pt-20 sm:pb-24">
            <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
              <div>
                <span className="badge badge-primary inline-flex bg-primary-soft text-primary border-primary/15">
                  Built for JAMB · WAEC · NECO · NABTEB · IJMB · JUPEB
                </span>
                <h1 className="mt-5 text-[2.375rem] leading-[1.06] font-bold tracking-tight sm:text-6xl">
                  Prepare together.
                  <br />
                  <span className="text-primary">Pass together.</span>
                </h1>
                <p className="mt-5 max-w-xl text-[1.0625rem] leading-relaxed text-ink-muted">
                  StudyForge is a serious exam-preparation workspace: a realistic CBT simulator,
                  live study rooms with a shared whiteboard, an AI tutor that explains instead of
                  handing you answers, and analytics that tell you what to study next.
                </p>
                <PublicOnly>
                  <div className="mt-8 flex flex-wrap items-center gap-3">
                    <Link href="/register" className="btn btn-primary btn-lg">
                      Create your free account
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </Link>
                    <Link href="/login" className="btn btn-secondary btn-lg">
                      I already have an account
                    </Link>
                  </div>
                  <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-muted">
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden />
                    Free to start · No card required · Works on low-end phones
                  </p>
                </PublicOnly>
                <SignedInOnly>
                  <div className="mt-8 flex flex-wrap items-center gap-3">
                    <Link href="/dashboard" className="btn btn-primary btn-lg">
                      Go to your dashboard
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </Link>
                  </div>
                </SignedInOnly>
              </div>

              {/* Product preview, built from real UI primitives */}
              <div className="relative" aria-hidden>
                <div className="card overflow-hidden shadow-pop">
                  <div className="flex items-center justify-between border-b border-line bg-canvas px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-danger/70" />
                      <span className="h-2.5 w-2.5 rounded-full bg-warning/70" />
                      <span className="h-2.5 w-2.5 rounded-full bg-success/70" />
                    </div>
                    <span className="text-[0.6875rem] font-medium text-ink-muted">
                      JAMB Mock · Physics · Q 24/60
                    </span>
                    <span className="badge badge-warning tabular-nums">41:12</span>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4 sm:grid-cols-[1fr_auto]">
                    <div className="rounded-control border border-line bg-surface p-3.5">
                      <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                        Question 24
                      </p>
                      <p className="mt-2 text-sm font-medium leading-relaxed">
                        A body of mass 2 kg is acted on by a resultant force of 6 N. What is its
                        acceleration?
                      </p>
                      <ul className="mt-3 space-y-1.5">
                        {[
                          ["A", "2 m/s²", false],
                          ["B", "3 m/s²", true],
                          ["C", "6 m/s²", false],
                          ["D", "12 m/s²", false],
                        ].map(([label, text, correct]) => (
                          <li
                            key={label as string}
                            className={`flex items-center gap-2.5 rounded-[8px] border px-2.5 py-1.5 text-sm ${
                              correct
                                ? "border-success/40 bg-success-soft font-medium"
                                : "border-line text-ink-muted"
                            }`}
                          >
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-semibold ${
                                correct
                                  ? "border-success bg-success text-white"
                                  : "border-line-strong"
                              }`}
                            >
                              {label as string}
                            </span>
                            {text as string}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="flex flex-row gap-3 sm:flex-col">
                      <div className="rounded-control border border-line bg-surface p-3 sm:w-36">
                        <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                          Progress
                        </p>
                        <div className="mt-2 grid grid-cols-6 gap-1">
                          {Array.from({ length: 24 }).map((_, i) => (
                            <span
                              key={i}
                              className={`h-4 rounded-[3px] ${
                                i < 14
                                  ? "bg-primary"
                                  : i < 17
                                    ? "bg-line-strong"
                                    : i === 23
                                      ? "bg-accent"
                                      : "bg-line"
                              }`}
                            />
                          ))}
                        </div>
                        <p className="mt-2 text-[0.6875rem] text-ink-muted">
                          14 answered · 3 skipped
                        </p>
                      </div>
                      <div className="rounded-control border border-line bg-surface p-3 sm:w-36">
                        <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                          Room · Live
                        </p>
                        <div className="mt-2 space-y-1.5">
                          {["Amaka", "Tunde", "Blessing"].map((n, i) => (
                            <div key={n} className="flex items-center gap-1.5 text-[0.75rem]">
                              <span
                                className="h-4 w-4 rounded-full"
                                style={{
                                  background: ["#4338CA", "#7C3AED", "#06B6D4"][i],
                                }}
                              />
                              <span className="text-ink-muted">{n}</span>
                              <span className="ml-auto h-1.5 w-1.5 rounded-full bg-success" />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* floating stat */}
                <div className="card absolute -bottom-5 -left-2 hidden px-3.5 py-2.5 shadow-pop sm:block">
                  <p className="text-[0.625rem] font-semibold uppercase tracking-wider text-ink-muted">
                    Last mock
                  </p>
                  <p className="text-lg font-semibold text-success">
                    74<span className="text-sm text-ink-muted">/100</span>
                  </p>
                </div>
              </div>
            </div>

            {/* stats strip */}
            <dl className="mt-14 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-4">
              {STATS.map((s) => (
                <div key={s.label} className="bg-surface px-4 py-4 text-center">
                  <dt className="sr-only">{s.label}</dt>
                  <dd>
                    <span className="block text-xl font-semibold tracking-tight text-ink">{s.value}</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">{s.label}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* --------------------------------------------------------- exams */}
        <section id="exams" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold sm:text-3xl">Every major Nigerian examination</h2>
                <p className="mt-2 max-w-2xl text-ink-muted">
                  One account, one workspace — switch tracks as your goals change. More boards can be
                  added without touching your data.
                </p>
              </div>
              <Link
                href="/past-questions"
                className="btn btn-secondary"
              >
                Browse the question bank
              </Link>
            </div>
            <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {EXAMS.map((e) => (
                <li
                  key={e.slug}
                  className="card card-hover px-4 py-3.5"
                >
                  <p className="text-sm font-semibold">{e.name}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">{e.note}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------------------ features */}
        <section id="features" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold sm:text-3xl">
              Not a quiz site. A learning ecosystem.
            </h2>
            <p className="mt-3 text-ink-muted">
              Everything here exists to move one number: the marks you get on exam day.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              const tone =
                f.tone === "primary"
                  ? "bg-primary-soft text-primary"
                  : f.tone === "secondary"
                    ? "bg-secondary-soft text-secondary"
                    : "bg-accent-soft text-[#0e7490]";
              return (
                <article key={f.title} className="card card-hover flex flex-col p-5">
                  <span className={`flex h-10 w-10 items-center justify-center rounded-[10px] ${tone}`}>
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-[0.9375rem] font-semibold">{f.title}</h3>
                  <p className="mt-1.5 flex-1 text-sm leading-relaxed text-ink-muted">{f.body}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* ------------------------------------------------------ how it works */}
        <section id="how" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
              <div>
                <h2 className="text-2xl font-semibold sm:text-3xl">Three steps to a better score</h2>
                <p className="mt-3 text-ink-muted">
                  No complicated setup. Answer a few questions during onboarding and StudyForge
                  builds your first practice plan.
                </p>
                <PublicOnly>
                  <Link href="/register" className="btn btn-primary mt-6">
                    Get started
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </PublicOnly>
                <SignedInOnly>
                  <Link href="/dashboard" className="btn btn-primary mt-6">
                    Go to your dashboard
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </SignedInOnly>
              </div>
              <ol className="space-y-4">
                {STEPS.map((s) => (
                  <li key={s.n} className="flex gap-4 rounded-card border border-line bg-canvas p-4">
                    <span className="text-sm font-bold text-primary tabular-nums">{s.n}</span>
                    <div>
                      <h3 className="text-[0.9375rem] font-semibold">{s.title}</h3>
                      <p className="mt-1 text-sm text-ink-muted">{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- principles */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-3">
            {[
              {
                icon: ShieldCheck,
                title: "Private by default",
                body: "Rooms are invite-only unless you publish them. Your results, profile and messages belong to you.",
              },
              {
                icon: MessagesSquare,
                title: "Real-time, honestly",
                body: "Chat, presence and whiteboard strokes sync over a live connection with automatic reconnection.",
              },
              {
                icon: Globe,
                title: "Ready to grow",
                body: "Built for Nigeria first, architected for any board, any country, any cohort that comes next.",
              },
            ].map((p) => {
              const Icon = p.icon;
              return (
                <div key={p.title} className="rounded-card border border-line bg-surface p-5">
                  <Icon className="h-5 w-5 text-secondary" aria-hidden />
                  <h3 className="mt-3 text-[0.9375rem] font-semibold">{p.title}</h3>
                  <p className="mt-1.5 text-sm text-ink-muted">{p.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* ------------------------------------------------------------- CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <div className="relative overflow-hidden rounded-card bg-dark px-6 py-12 text-center sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-70"
              style={{
                background:
                  "radial-gradient(45% 60% at 20% 0%, rgba(99,102,241,0.35), transparent 70%), radial-gradient(45% 60% at 85% 100%, rgba(6,182,212,0.25), transparent 70%)",
              }}
            />
            <div className="relative">
              <h2 className="text-2xl font-semibold text-white sm:text-3xl">
                Your next mock starts in under a minute.
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-[#cbd5e1]">
                Join StudyForge free, pick your examination, and see exactly where you stand today.
              </p>
              <PublicOnly>
                <div className="mt-7 flex flex-wrap justify-center gap-3">
                  <Link href="/register" className="btn btn-primary btn-lg">
                    Create free account
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                  <Link
                    href="/login"
                    className="btn btn-lg border border-white/25 bg-white/10 text-white hover:bg-white/15"
                  >
                    Log in
                  </Link>
                </div>
              </PublicOnly>
              <SignedInOnly>
                <div className="mt-7 flex flex-wrap justify-center gap-3">
                  <Link href="/dashboard" className="btn btn-primary btn-lg">
                    Go to your dashboard
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              </SignedInOnly>
            </div>
          </div>
        </section>
      </PageMain>

      {/* ---------------------------------------------------------- footer */}
      <PublicOnly>
        <footer className="border-t border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-sm">
              <Logo />
              <p className="mt-3 text-sm text-ink-muted">
                A collaborative preparation platform for Nigerian students — built to grow into a
                global learning ecosystem.
              </p>
            </div>
            <nav className="grid grid-cols-2 gap-x-10 gap-y-2 text-sm sm:grid-cols-3" aria-label="Footer">
              {[
                ["Product", [["Features", "#features"], ["Past questions", "/past-questions"], ["Help & FAQ", "/help"]]],
                ["Account", [["Log in", "/login"], ["Create account", "/register"]]],
                ["Contact", [["support@studyforge.xyz", "mailto:support@studyforge.xyz"], ["hello@studyforge.xyz", "mailto:hello@studyforge.xyz"], ["security@studyforge.xyz", "mailto:security@studyforge.xyz"]]],
              ].map(([title, links]) => (
                <div key={title as string}>
                  <p className="font-semibold">{title as string}</p>
                  <ul className="mt-2 space-y-1.5">
                    {(links as [string, string][]).map(([label, href]) => (
                      <li key={label}>
                        <a
                          href={href}
                          className="text-ink-muted transition-colors hover:text-ink"
                        >
                          {label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
          <div className="mt-8 flex flex-col gap-2 border-t border-line pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} StudyForge. All rights reserved.</p>
            <p>
              <a href="mailto:support@studyforge.xyz" className="hover:text-ink">support@studyforge.xyz</a>
              · Made for students who intend to pass.
            </p>
          </div>
        </div>
      </footer>
      </PublicOnly>
    </div>
  );
}
