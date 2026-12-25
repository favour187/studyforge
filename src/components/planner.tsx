"use client";

import * as React from "react";
import Link from "next/link";
import {
  Button,
  Badge,
  Modal,
  Field,
  Input,
  Select,
  Alert,
  EmptyState,
  Spinner,
} from "@/components/ui";
import { cn, relativeTime } from "@/lib/utils";
import {
  Calendar,
  CheckCircle2,
  Circle,
  Plus,
  Timer,
  Play,
  Pause,
  Square,
  Trash2,
  Target,
  Flame,
} from "lucide-react";

type Task = {
  id: string;
  title: string;
  kind: string;
  scheduled_for: string;
  scheduled_time: string | null;
  minutes: number;
  completed: boolean;
  completed_at: string | null;
  subject_name: string | null;
  subject_colour: string | null;
};

type Plan = {
  id: string;
  name: string;
  start_date: string;
  end_date: string | null;
  goal_minutes: number;
  status: string;
};

type Session = {
  id: string;
  started_at: string;
  ended_at: string | null;
  seconds: number;
  kind: string;
  label: string | null;
};

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

const KINDS: Record<string, string> = {
  read: "Read",
  practice: "Practice",
  revise: "Revise",
  mock: "Mock",
};

export function PlannerClient() {
  const [plan, setPlan] = React.useState<Plan | null>(null);
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [sessions, setSessions] = React.useState<Session[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);

  // focus timer
  const [timerRunning, setTimerRunning] = React.useState(false);
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [elapsed, setElapsed] = React.useState(0);
  const [duration, setDuration] = React.useState(25 * 60);
  const [phase, setPhase] = React.useState<"focus" | "break">("focus");
  const [timerLabel, setTimerLabel] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/plans");
      const d = await res.json();
      setPlan(d.plan);
      setTasks(d.tasks ?? []);
      setSessions(d.sessions ?? []);
    } catch {
      setError("Could not load your plan.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // week window
  const [weekStart, setWeekStart] = React.useState(() => {
    const now = new Date();
    const day = now.getDay() === 0 ? 6 : now.getDay() - 1; // Monday start
    return addDays(now, -day);
  });
  const days = React.useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );
  const today = iso(new Date());

  const taskByDay = React.useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      const arr = map.get(t.scheduled_for) ?? [];
      arr.push(t);
      map.set(t.scheduled_for, arr);
    }
    return map;
  }, [tasks]);

  const doneCount = tasks.filter((t) => t.completed).length;
  const plannedMinutes = tasks.reduce((s, t) => s + (t.minutes || 0), 0);

  // ---- timer ----
  React.useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setElapsed((e) => {
        if (e + 1 >= duration) {
          window.clearInterval(id);
          void stopSession();
          setTimerRunning(false);
          // switch phase
          setPhase((p) => (p === "focus" ? "break" : "focus"));
          setElapsed(0);
          setDuration((d) => (phase === "focus" ? 5 * 60 : 25 * 60));
          return 0;
        }
        return e + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning, duration, phase]);

  async function startSession() {
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: timerLabel || undefined, kind: "focus" }),
      });
      const d = await res.json();
      if (res.ok) {
        setSessionId(d.sessionId);
        setTimerRunning(true);
        setElapsed(0);
      }
    } catch {
      setError("Could not start the timer.");
    }
  }

  async function stopSession() {
    if (!sessionId) return;
    try {
      await fetch("/api/sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
    } catch {
      /* ignore */
    } finally {
      setSessionId(null);
      await load();
    }
  }

  function resetTimer() {
    setTimerRunning(false);
    setElapsed(0);
    if (sessionId) void stopSession();
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl py-16">
        <Spinner label="Loading your planner…" />
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-semibold">Study Planner</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Turn your syllabus into a weekly schedule you can actually keep.
        </p>
        <div className="mt-6">
          <EmptyState
            icon={<Calendar className="h-5 w-5" />}
            title="No active plan yet"
            description="Create a plan with your exam target and goal hours. We'll lay out a seven-day week you can fill with tasks."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <Target className="h-4 w-4" />
                Create my plan
              </Button>
            }
          />
        </div>
        <CreatePlanModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => void load()} />
      </div>
    );
  }

  const endDate = plan.end_date ? new Date(plan.end_date) : null;
  const endLabel =
    endDate && !Number.isNaN(endDate.getTime()) ? endDate.toLocaleDateString() : null;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{plan.name}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Started {relativeTime(plan.start_date)}
            {endLabel ? ` · ends ${endLabel}` : ""} · goal{" "}
            {Math.round(plan.goal_minutes / 60)}h/week
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setAddOpen(true)} icon={<Plus className="h-4 w-4" />}>
            Add task
          </Button>
        </div>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        <StatCard
          icon={<CheckCircle2 className="h-4 w-4 text-success" />}
          label="Tasks done"
          value={`${doneCount}/${tasks.length}`}
          sub={`${plannedMinutes} min planned`}
        />
        <StatCard
          icon={<Timer className="h-4 w-4 text-primary" />}
          label="Focus time"
          value={`${Math.round(sessions.reduce((s, x) => s + x.seconds, 0) / 60)} min`}
          sub={`${sessions.length} sessions logged`}
        />
        <StatCard
          icon={<Flame className="h-4 w-4 text-warning" />}
          label="Streak"
          value="Keep it going"
          sub="Finish one task today"
        />
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
        {/* week */}
        <div className="lg:col-span-2">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-semibold">This week</h2>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setWeekStart(addDays(weekStart, -7))}>
                ←
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setWeekStart(addDays(weekStart, 7))}>
                →
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 xl:grid-cols-7">
            {days.map((d) => {
              const key = iso(d);
              const dayTasks = taskByDay.get(key) ?? [];
              const isToday = key === today;
              return (
                <div
                  key={key}
                  className={cn(
                    "rounded-card border bg-surface p-2.5",
                    isToday ? "border-primary ring-1 ring-primary/20" : "border-line",
                  )}
                >
                  <p
                    className={cn(
                      "text-[0.6875rem] font-semibold uppercase tracking-wide",
                      isToday ? "text-primary" : "text-ink-muted",
                    )}
                  >
                    {d.toLocaleDateString(undefined, { weekday: "short" })} {d.getDate()}
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {dayTasks.length === 0 ? (
                      <li className="text-[0.6875rem] text-ink-faint">—</li>
                    ) : (
                      dayTasks.map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`/api/tasks/${t.id}`, {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ completed: !t.completed }),
                              });
                              if (res.ok) {
                                setTasks((prev) =>
                                  prev.map((x) =>
                                    x.id === t.id
                                      ? { ...x, completed: !x.completed, completed_at: !x.completed ? new Date().toISOString() : null }
                                      : x,
                                  ),
                                );
                              }
                            }}
                            className="flex w-full items-start gap-1.5 rounded-md px-1 py-1 text-left hover:bg-canvas"
                          >
                            <span className="sr-only">{t.completed ? "Uncomplete: " : "Complete: "}</span>
                            {t.completed ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                            ) : (
                              <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
                            )}
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[0.6875rem] leading-tight",
                                  t.completed && "text-ink-faint line-through",
                                )}
                              >
                                {t.title}
                              </span>
                              <span className="block text-[0.625rem] text-ink-faint">
                                {KINDS[t.kind] ?? t.kind} · {t.minutes}m
                                {t.scheduled_time ? ` · ${t.scheduled_time}` : ""}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              );
            })}
          </div>

          {tasks.length > 0 && (
            <ul className="mt-4 divide-y divide-line rounded-card border border-line bg-surface">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch(`/api/tasks/${t.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ completed: !t.completed }),
                      });
                      if (res.ok) {
                        setTasks((prev) =>
                          prev.map((x) =>
                            x.id === t.id
                              ? { ...x, completed: !x.completed, completed_at: !x.completed ? new Date().toISOString() : null }
                              : x,
                          ),
                        );
                      }
                    }}
                    aria-label={`${t.completed ? "Uncomplete" : "Complete"} ${t.title}`}
                  >
                    {t.completed ? (
                      <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                    ) : (
                      <Circle className="h-4 w-4 text-ink-faint" aria-hidden />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-sm", t.completed && "text-ink-faint line-through")}>
                      {t.title}
                    </p>
                    <p className="text-[0.6875rem] text-ink-muted">
                      {t.scheduled_for}
                      {t.scheduled_time ? ` · ${t.scheduled_time}` : ""} · {t.minutes} min
                      {t.subject_name ? ` · ${t.subject_name}` : ""}
                    </p>
                  </div>
                  <Badge tone={t.completed ? "success" : "neutral"}>
                    {t.completed ? "Done" : (KINDS[t.kind] ?? t.kind)}
                  </Badge>
                  <button
                    type="button"
                    aria-label={`Delete ${t.title}`}
                    onClick={async () => {
                      await fetch(`/api/tasks/${t.id}`, { method: "DELETE" });
                      setTasks((prev) => prev.filter((x) => x.id !== t.id));
                    }}
                    className="rounded-md p-1.5 text-ink-faint hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* focus timer */}
        <div>
          <h2 className="mb-2.5 text-sm font-semibold">Focus timer</h2>
          <div className="rounded-card border border-line bg-surface p-5 text-center">
            <Badge tone={phase === "focus" ? "primary" : "accent"}>
              {phase === "focus" ? "Focus" : "Break"}
            </Badge>
            <p className="mt-3 font-mono text-5xl font-bold tracking-tight">
              {String(Math.floor((duration - elapsed) / 60)).padStart(2, "0")}:
              {String((duration - elapsed) % 60).padStart(2, "0")}
            </p>

            <div className="mx-auto mt-3 max-w-[220px]">
              <input
                value={timerLabel}
                onChange={(e) => setTimerLabel(e.target.value)}
                placeholder="What are you working on?"
                aria-label="Session label"
                className="field h-8 text-center text-xs"
              />
            </div>

            <div className="mt-4 flex justify-center gap-2">
              {!timerRunning ? (
                <Button onClick={startSession} icon={<Play className="h-4 w-4" />}>
                  Start
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => setTimerRunning(false)} icon={<Pause className="h-4 w-4" />}>
                  Pause
                </Button>
              )}
              <Button variant="ghost" onClick={resetTimer} icon={<Square className="h-4 w-4" />}>
                Reset
              </Button>
            </div>

            <div className="mt-4 flex justify-center gap-1.5">
              {[15, 25, 45, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setDuration(m * 60);
                    setElapsed(0);
                  }}
                  className={cn(
                    "rounded-md px-2 py-1 text-[0.6875rem] font-medium",
                    duration === m * 60 ? "bg-primary-soft text-primary" : "text-ink-muted hover:bg-canvas",
                  )}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>

          <h2 className="mb-2.5 mt-5 text-sm font-semibold">Recent sessions</h2>
          {sessions.length === 0 ? (
            <p className="rounded-card border border-dashed border-line p-4 text-center text-xs text-ink-muted">
              No sessions yet — start the timer to log your first.
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-card border border-line bg-surface">
              {sessions.slice(0, 8).map((s) => (
                <li key={s.id} className="flex items-center justify-between px-3.5 py-2 text-xs">
                  <span className="truncate pr-2">{s.label ?? s.kind}</span>
                  <span className="shrink-0 text-ink-muted">
                    {Math.round(s.seconds / 60)}m · {relativeTime(s.started_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-5 rounded-card border border-line bg-primary-soft/40 p-4">
            <p className="text-xs font-medium text-ink">Reading from your results</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Check your{" "}
              <Link href="/analytics" className="font-medium text-primary hover:underline">
                analytics
              </Link>{" "}
              for weak topics, then add them here as practice tasks.
            </p>
          </div>
        </div>
      </div>

      <CreatePlanModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => void load()} />
      <AddTaskModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={() => void load()} />
    </div>
  );
}

function StatCard({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
        {icon}
        {label}
      </div>
      <p className="mt-2 text-xl font-semibold">{value}</p>
      <p className="mt-0.5 text-[0.6875rem] text-ink-muted">{sub}</p>
    </div>
  );
}

function CreatePlanModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = React.useState("My study plan");
  const [startDate, setStartDate] = React.useState(iso(new Date()));
  const [endDate, setEndDate] = React.useState("");
  const [hours, setHours] = React.useState("20");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          startDate,
          endDate: endDate || undefined,
          goalMinutes: Math.round(Number(hours || 0) * 60),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? "Could not create the plan.");
        setLoading(false);
        return;
      }
      onCreated();
      onClose();
    } catch {
      setError("Network problem — try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a study plan"
      description="Set your target and weekly goal — you can fill in tasks next."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} disabled={name.trim().length < 2}>
            Create plan
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}
        <Field label="Plan name" htmlFor="pl-name">
          <Input id="pl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <Field label="Start date" htmlFor="pl-start">
            <Input
              id="pl-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </Field>
          <Field label="Target end date (optional)" htmlFor="pl-end">
            <Input id="pl-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Weekly study goal (hours)" htmlFor="pl-hours">
          <Input
            id="pl-hours"
            type="number"
            min={1}
            max={100}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function AddTaskModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = React.useState("");
  const [kind, setKind] = React.useState("practice");
  const [date, setDate] = React.useState(todayIso());
  const [time, setTime] = React.useState("");
  const [minutes, setMinutes] = React.useState("30");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setTitle("");
      setKind("practice");
      setDate(todayIso());
      setTime("");
      setMinutes("30");
      setError(null);
    }
  }, [open]);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          kind,
          scheduledFor: date,
          scheduledTime: time || undefined,
          minutes: Number(minutes || 30),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? "Could not add the task.");
        setLoading(false);
        return;
      }
      onCreated();
      onClose();
    } catch {
      setError("Network problem — try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a task"
      description="Plan a specific block of work for a day this week."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} disabled={title.trim().length < 3}>
            Add task
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}
        <Field label="What will you do?" htmlFor="t-title">
          <Input
            id="t-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 20 past questions on Ohm's law"
            maxLength={160}
          />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
          <Field label="Type" htmlFor="t-kind">
            <Select id="t-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="read">Read</option>
              <option value="practice">Practice</option>
              <option value="revise">Revise</option>
              <option value="mock">Mock</option>
            </Select>
          </Field>
          <Field label="Date" htmlFor="t-date">
            <Input id="t-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Time (optional)" htmlFor="t-time">
            <Input id="t-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        <Field label="Estimated minutes" htmlFor="t-min">
          <Input
            id="t-min"
            type="number"
            min={5}
            max={600}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function todayIso(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}
