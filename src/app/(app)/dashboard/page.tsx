import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { getOverview, getRecommendations, getTodayTasks, getSubjectStats } from "@/lib/analytics";
import { Badge, ButtonLink, ProgressBar, EmptyState, Stat, Card, CardBody, CardHeader } from "@/components/ui";
import { relativeTime, cn } from "@/lib/utils";
import { AiCoach } from "@/components/ai-coach";
import {
  Flame,
  Target,
  PlayCircle,
  CheckCircle2,
  Lightbulb,
  ArrowRight,
  Users,
  CalendarCheck,
  Clock,
} from "lucide-react";

export const metadata: Metadata = { title: "Dashboard" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};

export default async function DashboardPage() {
  const user = (await getCurrentUser())!;

  // Each section fails soft: a quota/outage day degrades a widget, never
  // the whole dashboard — a brand-new user must always land somewhere.
  const safe = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
    p.catch((err) => {
      console.error("[dashboard] section degraded:", err);
      return fallback;
    });

  const [overview, recommendations, tasks, subjects, inProgress, recent, publicRooms, unread] =
    await Promise.all([
      safe(getOverview(user.id, 30), {
        questionsAnswered: 0,
        accuracy: 0,
        studyMinutes: 0,
        streakDays: 0,
        attemptsCount: 0,
        avgPercent: 0,
        bestPercent: 0,
        trend: [],
      } satisfies Awaited<ReturnType<typeof getOverview>>),
      safe(getRecommendations(user.id, 4), [] as Awaited<ReturnType<typeof getRecommendations>>),
      safe(getTodayTasks(user.id), [] as Awaited<ReturnType<typeof getTodayTasks>>),
      safe(getSubjectStats(user.id), [] as Awaited<ReturnType<typeof getSubjectStats>>),
      safe(query<{ id: string; exam_name: string; answered_count: number; total_questions: number }>(
        `SELECT a.id, e.name AS exam_name, a.answered_count, a.total_questions
           FROM exam_attempts a JOIN examinations e ON e.id = a.exam_id
          WHERE a.user_id = ?1 AND a.status = 'in_progress'
          ORDER BY a.started_at DESC LIMIT 2`,
        [user.id],
      ), [] as { id: string; exam_name: string; answered_count: number; total_questions: number }[]),
      safe(query<{ id: string; exam_name: string; score_percent: number; submitted_at: Date; correct_count: number; total_questions: number }>(
        `SELECT a.id, e.name AS exam_name, a.score_percent, a.submitted_at, a.correct_count, a.total_questions
           FROM exam_attempts a JOIN examinations e ON e.id = a.exam_id
          WHERE a.user_id = ?1 AND a.status = 'submitted'
          ORDER BY a.submitted_at DESC LIMIT 4`,
        [user.id],
      ), [] as { id: string; exam_name: string; score_percent: number; submitted_at: Date; correct_count: number; total_questions: number }[]),
      safe(query<{ id: string; name: string; participant_count: number; subject_name: string | null }>(
        `SELECT r.id, r.name,
                (SELECT count(*) FROM room_participants p WHERE p.room_id = r.id AND p.status = 'active') AS participant_count,
                s.name AS subject_name
           FROM study_rooms r
           LEFT JOIN subjects s ON s.id = r.subject_id
          WHERE r.visibility = 'public' AND r.archived_at IS NULL
          ORDER BY participant_count DESC, r.created_at DESC
          LIMIT 3`,
      ), [] as { id: string; name: string; participant_count: number; subject_name: string | null }[]),
      safe(query<{ c: number }>(
        `SELECT count(*) AS c FROM notifications WHERE user_id = ?1 AND read_at IS NULL`,
        [user.id],
      ), [{ c: 0 }]),
    ]);

  const doneToday = tasks.filter((t) => t.status === "done").length;

  return (
    <div className="mx-auto max-w-6xl">
      {/* ---------------------------------------------------------- greeting */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-muted">
            {greeting()},{" "}
            <span className="font-semibold text-ink">{user.displayName.split(" ")[0]}</span>
          </p>
          <h1 className="mt-1 text-2xl font-semibold">Let&apos;s make today count.</h1>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold",
              overview.streakDays > 0
                ? "border-warning/30 bg-warning-soft text-warning"
                : "border-line bg-surface text-ink-muted",
            )}
            title="Consecutive active days"
          >
            <Flame className="h-4 w-4" aria-hidden />
            {overview.streakDays} day streak
          </span>
          <ButtonLink href="/exams" size="sm">
            <PlayCircle className="h-4 w-4" aria-hidden />
            Start practice
          </ButtonLink>
              <span className="hidden sm:inline-flex items-center gap-1.5">
                <Link
                  href="/classrooms"
                  className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-primary/40 hover:text-ink"
                >
                  AI Classrooms — the teacher speaks
                </Link>
                <Link
                  href="/library"
                  className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-primary/40 hover:text-ink"
                >
                  Books Library — prescribed texts
                </Link>
              </span>
        </div>
      </div>

      {unread[0]?.c > 0 ? (
        <Link
          href="/notifications"
          className="mt-4 flex items-center gap-2 rounded-control border border-primary/20 bg-primary-soft px-4 py-2.5 text-sm text-primary transition-colors hover:border-primary/40"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />
          You have {unread[0].c} unread notification{unread[0].c === 1 ? "" : "s"}
          <ArrowRight className="ml-auto h-4 w-4" aria-hidden />
        </Link>
      ) : null}

      {/* -------------------------------------------------------- stat tiles */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Questions · 30 days"
          value={overview.questionsAnswered.toLocaleString()}
          sub="across every practice mode"
        />
        <Stat
          label="Accuracy"
          value={`${overview.accuracy}%`}
          tone={
            overview.accuracy >= 70 ? "success" : overview.accuracy >= 50 ? "warning" : "danger"
          }
          sub={overview.questionsAnswered === 0 ? "answer questions to unlock" : "all subjects combined"}
        />
        <Stat
          label="Attempts"
          value={overview.attemptsCount}
          sub={`avg ${overview.avgPercent}% · best ${overview.bestPercent}%`}
          tone="accent"
        />
        <Stat
          label="Study time"
          value={
            overview.studyMinutes >= 60
              ? `${Math.floor(overview.studyMinutes / 60)}h ${overview.studyMinutes % 60}m`
              : `${overview.studyMinutes}m`
          }
          sub="logged focus sessions"
          tone="neutral"
        />
      </div>

      <AiCoach />

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {/* ------------------------------------------------ resume / today */}
          {inProgress.length > 0 && (
            <Card>
              <CardHeader
                title="Pick up where you left off"
                description="Your unfinished papers are waiting exactly as you left them."
              />
              <CardBody className="space-y-2.5">
                {inProgress.map((a) => (
                  <Link
                    key={a.id}
                    href={`/cbt/${a.id}`}
                    className="flex items-center gap-4 rounded-control border border-line px-4 py-3 transition-colors hover:border-primary/40 hover:bg-primary-soft"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.exam_name}</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {a.answered_count}/{a.total_questions} answered
                      </p>
                      <ProgressBar
                        value={(a.answered_count / Math.max(1, a.total_questions)) * 100}
                        className="mt-2 max-w-56"
                      />
                    </div>
                    <Badge tone="primary">Resume</Badge>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}

          {/* ------------------------------------------------------ study plan */}
          <Card>
            <CardHeader
              title="Today's plan"
              description={
                tasks.length > 0
                  ? `${doneToday} of ${tasks.length} completed`
                  : "Nothing scheduled for today"
              }
              action={
                <Link href="/planner" className="text-xs font-medium text-primary hover:underline">
                  Open planner
                </Link>
              }
            />
            <CardBody>
              {tasks.length === 0 ? (
                <EmptyState
                  icon={<CalendarCheck className="h-5 w-5" />}
                  title="Your day is clear"
                  description="Add a study task so today has a direction — or run a practice set instead."
                  action={
                    <ButtonLink href="/planner" size="sm" variant="secondary">
                      Plan my day
                    </ButtonLink>
                  }
                />
              ) : (
                <ul className="space-y-2">
                  {tasks.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center gap-3 rounded-control border border-line px-3.5 py-2.5"
                    >
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                          t.status === "done" ? "border-success bg-success text-white" : "border-line-strong",
                        )}
                        aria-hidden
                      >
                        {t.status === "done" && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate text-sm",
                            t.status === "done" ? "text-ink-muted line-through" : "font-medium",
                          )}
                        >
                          {t.title}
                        </span>
                        <span className="block text-[0.6875rem] text-ink-muted">
                          {t.subject_name ? `${t.subject_name} · ` : ""}
                          {t.start_time ? `${t.start_time} · ` : ""}
                          {t.duration_minutes} min
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* --------------------------------------------------- recommendations */}
          <Card>
            <CardHeader
              title="Recommended next"
              description="Built from your actual accuracy, not guesswork."
              action={
                <Link href="/analytics" className="text-xs font-medium text-primary hover:underline">
                  Full analytics
                </Link>
              }
            />
            <CardBody className="space-y-2.5">
              {recommendations.map((r) => (
                <div
                  key={r.title}
                  className="flex items-start gap-3 rounded-control border border-line px-4 py-3"
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                      r.kind === "weak"
                        ? "bg-danger-soft text-danger"
                        : r.kind === "strong"
                          ? "bg-success-soft text-success"
                          : "bg-primary-soft text-primary",
                    )}
                    aria-hidden
                  >
                    <Lightbulb className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{r.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{r.body}</p>
                  </div>
                  {r.accuracy !== null ? (
                    <Badge
                      tone={r.accuracy >= 60 ? "success" : "danger"}
                      className="shrink-0"
                    >
                      {r.accuracy}%
                    </Badge>
                  ) : null}
                </div>
              ))}
            </CardBody>
          </Card>
        </div>

        {/* --------------------------------------------------------- right col */}
        <div className="space-y-5">
          {/* subject snapshot */}
          <Card>
            <CardHeader
              title="Subject snapshot"
              description="Accuracy across everything you've attempted."
            />
            <CardBody>
              {subjects.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  Answer a few questions and your subject breakdown appears here.
                </p>
              ) : (
                <ul className="space-y-3">
                  {subjects.slice(0, 6).map((s) => (
                    <li key={s.subjectId}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 font-medium">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ background: s.colour }}
                            aria-hidden
                          />
                          {s.subjectName}
                        </span>
                        <span className="tabular-nums text-ink-muted">
                          {s.correct}/{s.answered} ·{" "}
                          <span
                            className={cn(
                              "font-semibold",
                              s.accuracy >= 70 ? "text-success" : s.accuracy >= 50 ? "text-warning" : "text-danger",
                            )}
                          >
                            {s.accuracy}%
                          </span>
                        </span>
                      </div>
                      <ProgressBar
                        value={s.accuracy}
                        tone={s.accuracy >= 70 ? "success" : s.accuracy >= 50 ? "warning" : "danger"}
                        className="mt-1.5"
                        label={`${s.subjectName} accuracy`}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* recent results */}
          <Card>
            <CardHeader
              title="Recent results"
              action={
                <Link href="/results" className="text-xs font-medium text-primary hover:underline">
                  All
                </Link>
              }
            />
            <CardBody>
              {recent.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  No submitted attempts yet.{" "}
                  <Link href="/exams" className="font-medium text-primary hover:underline">
                    Start one
                  </Link>
                  .
                </p>
              ) : (
                <ul className="space-y-2">
                  {recent.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={`/results/${r.id}`}
                        className="flex items-center justify-between gap-3 rounded-control border border-line px-3.5 py-2.5 transition-colors hover:bg-canvas"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{r.exam_name}</span>
                          <span className="block text-[0.6875rem] text-ink-muted">
                            {relativeTime(r.submitted_at)}
                          </span>
                        </span>
                        <Badge
                          tone={
                            r.score_percent >= 70 ? "success" : r.score_percent >= 50 ? "warning" : "danger"
                          }
                        >
                          {Math.round(r.score_percent)}%
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* live rooms */}
          <Card>
            <CardHeader
              title="Public study rooms"
              description="Study together in real time."
              action={
                <Link href="/rooms" className="text-xs font-medium text-primary hover:underline">
                  All rooms
                </Link>
              }
            />
            <CardBody>
              {publicRooms.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-5 w-5" />}
                  title="No public rooms yet"
                  description="Create one and share the code with your friends."
                  action={
                    <ButtonLink href="/rooms" size="sm" variant="secondary">
                      Create a room
                    </ButtonLink>
                  }
                />
              ) : (
                <ul className="space-y-2">
                  {publicRooms.map((r) => (
                    <li key={r.id}>
                      <Link
                        href={`/rooms/${r.id}`}
                        className="flex items-center gap-3 rounded-control border border-line px-3.5 py-2.5 transition-colors hover:bg-canvas"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-secondary">
                          <Users className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{r.name}</span>
                          <span className="block text-[0.6875rem] text-ink-muted">
                            {r.subject_name ?? "General"}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-ink-muted">
                          <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
                          {r.participant_count}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* quick links */}
          <div className="grid grid-cols-2 gap-3">
            <Link
              href="/tutor"
              className="card card-hover flex items-center gap-2.5 px-4 py-3 text-sm font-medium"
            >
              <Target className="h-4 w-4 text-secondary" aria-hidden />
              Ask AI tutor
            </Link>
            <Link
              href="/planner"
              className="card card-hover flex items-center gap-2.5 px-4 py-3 text-sm font-medium"
            >
              <Clock className="h-4 w-4 text-accent" aria-hidden />
              Focus timer
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
