"use client";

/**
 * The dashboard's adaptive coach.
 *
 * Three jobs, all driven by the student's own answer history:
 *   1. show where they are actually losing marks,
 *   2. let them ask about one of those gaps without leaving the page,
 *   3. rebuild the open study tasks around the gaps on request.
 */
import * as React from "react";
import Link from "next/link";
import { Button, Alert, Spinner } from "@/components/ui";
import { cn } from "@/lib/utils";
import { Sparkles, Target, Send, RefreshCw, ArrowRight, TrendingDown, CheckCircle2 } from "lucide-react";

type WeakSubject = { subject_id: string; subject_name: string; total: number; correct: number; percent: number };
type WeakTopic = {
  topic_id: string | null;
  topic_name: string;
  subject_name: string;
  total: number;
  correct: number;
  percent: number;
};
type Insights = {
  weakSubjects: WeakSubject[];
  weakTopics: WeakTopic[];
  trend: { score: number | null; at: string }[];
  overall: number | null;
  delta: number | null;
  answered: number;
};

type ChatMsg = { role: "user" | "assistant"; content: string };

export function AiCoach({ examHref = "/exams" }: { examHref?: string }) {
  const [insights, setInsights] = React.useState<Insights | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<ChatMsg[]>([]);
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [chatError, setChatError] = React.useState<string | null>(null);
  const [rebuilding, setRebuilding] = React.useState(false);
  const [rebuildMsg, setRebuildMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/insights")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) {
          if (d.error) setLoadError(d.error);
          else setInsights(d as Insights);
        }
      })
      .catch(() => !cancelled && setLoadError("Could not load your insights."));
    return () => {
      cancelled = true;
    };
  }, []);

  async function ask(topic?: string) {
    const body = (topic ? `Why is ${topic} tricky, and how do I improve fast? ` : "") + draft.trim();
    if (!body.trim() || sending) return;
    setSending(true);
    setChatError(null);
    setDraft("");
    setMessages((m) => [...m, { role: "user", content: body }]);
    try {
      const res = await fetch("/api/tutor/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: body, contextType: "tutor" }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChatError(d.error ?? "The coach could not reply. Try again.");
        setMessages((m) => m.slice(0, -1));
        setDraft(body);
        return;
      }
      setMessages((m) => [...m, { role: "assistant", content: d.reply }]);
    } catch {
      setChatError("Network problem — your message wasn't sent.");
      setMessages((m) => m.slice(0, -1));
      setDraft(body);
    } finally {
      setSending(false);
    }
  }

  async function rebuild() {
    setRebuilding(true);
    setRebuildMsg(null);
    try {
      const res = await fetch("/api/coach/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRebuildMsg(d.error ?? "Could not rebuild the plan.");
        return;
      }
      setRebuildMsg(`Plan rebuilt — ${d.tasks} new task${d.tasks === 1 ? "" : "s"} aimed at your weak areas.`);
    } catch {
      setRebuildMsg("Network problem — the plan was not changed.");
    } finally {
      setRebuilding(false);
    }
  }

  const worst = insights?.weakTopics?.[0] ?? insights?.weakSubjects?.[0] ?? null;
  const worstName =
    worst && "topic_name" in worst ? worst.topic_name : worst && "subject_name" in worst ? worst.subject_name : null;

  return (
    <section aria-labelledby="coach-heading" className="mt-6 rounded-card border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="coach-heading" className="flex items-center gap-2 text-base font-semibold">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden />
            AI coach
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Built from your {insights?.answered ?? 0} answered question{insights?.answered === 1 ? "" : "s"} — not guesses.
          </p>
        </div>
        <Button size="sm" onClick={rebuild} loading={rebuilding} variant="secondary">
          {!rebuilding ? <RefreshCw className="h-4 w-4" aria-hidden /> : null}
          Rebuild my plan
        </Button>
      </div>

      {rebuildMsg ? (
        <div className="mt-3">
          <Alert onDismiss={() => setRebuildMsg(null)}>{rebuildMsg}</Alert>
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-3">
          <Alert onDismiss={() => setLoadError(null)}>{loadError}</Alert>
        </div>
      ) : null}

      {!insights && !loadError ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-ink-muted">
          <Spinner label="Reading your answer history…" />
        </div>
      ) : null}

      {insights ? (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
          {/* ------------------------------------------------ weak areas */}
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Target className="h-4 w-4 text-danger" aria-hidden />
              Where you are losing marks
            </h3>

            {insights.weakTopics.length === 0 && insights.weakSubjects.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">
                Not enough answered questions yet — finish a practice set and this fills in.
              </p>
            ) : null}

            {insights.weakSubjects.length > 0 ? (
              <ul className="mt-3 space-y-2.5">
                {insights.weakSubjects.slice(0, 5).map((s) => (
                  <li key={s.subject_id}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium text-ink">{s.subject_name}</span>
                      <span className="tabular-nums text-ink-muted">
                        {s.correct}/{s.total} · <span className="text-danger">{s.percent}%</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          s.percent < 50 ? "bg-danger" : s.percent < 75 ? "bg-warning" : "bg-success",
                        )}
                        style={{ width: `${Math.max(4, s.percent)}%` }}
                        role="img"
                        aria-label={`${s.percent}% correct in ${s.subject_name}`}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {insights.weakTopics.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {insights.weakTopics.slice(0, 4).map((t) => (
                  <button
                    key={`${t.topic_id ?? t.topic_name}`}
                    type="button"
                    onClick={() => ask(t.topic_name)}
                    className="group inline-flex items-center gap-1.5 rounded-full border border-danger/30 bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger transition-colors hover:border-danger/60"
                    title={`Ask the coach about ${t.topic_name}`}
                  >
                    <TrendingDown className="h-3 w-3" aria-hidden />
                    {t.topic_name}
                    <span className="text-danger/70">{t.percent}%</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {worstName ? (
                <Button size="sm" onClick={() => ask(worstName)}>
                  <Sparkles className="h-4 w-4" aria-hidden />
                  Fix my weakest area
                </Button>
              ) : null}
              <Link href={examHref} className="text-sm font-medium text-primary hover:underline">
                Practise these now <ArrowRight className="inline h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>

            {insights.overall !== null ? (
              <p className="mt-4 text-xs text-ink-muted">
                Average score {insights.overall}%
                {insights.delta !== null ? (
                  <span className={cn("ml-1 font-semibold", insights.delta >= 0 ? "text-success" : "text-danger")}>
                    {insights.delta >= 0 ? "▲" : "▼"} {Math.abs(insights.delta)} pts recently
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>

          {/* ------------------------------------------------ ask the coach */}
          <div className="flex min-h-[240px] flex-col">
            <h3 className="text-sm font-semibold">Ask about a weak spot</h3>
            <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto rounded-control border border-line bg-canvas p-3">
              {messages.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  {worstName
                    ? `Try: “Why is ${worstName} tricky, and how do I improve fast?”`
                    : "Ask anything about a topic you are struggling with."}
                </p>
              ) : (
                messages.map((m, i) => (
                  <div
                    key={i}
                    className={cn(
                      "max-w-[92%] whitespace-pre-wrap rounded-control px-3 py-2 text-sm leading-relaxed",
                      m.role === "user"
                        ? "ml-auto bg-primary text-white"
                        : "border border-line bg-surface text-ink",
                    )}
                  >
                    {m.content}
                  </div>
                ))
              )}
              {sending ? (
                <div className="flex items-center gap-2 text-sm text-ink-muted">
                  <Spinner label="Thinking…" />
                </div>
              ) : null}
            </div>

            {chatError ? (
              <div className="mt-2">
                <Alert onDismiss={() => setChatError(null)}>{chatError}</Alert>
              </div>
            ) : null}

            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void ask();
              }}
            >
              <label htmlFor="coach-ask" className="sr-only">
                Ask the coach a question
              </label>
              <input
                id="coach-ask"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={worstName ? `Ask about ${worstName}…` : "Ask the coach…"}
                maxLength={400}
                className="min-w-0 flex-1 rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-primary focus:outline-none"
              />
              <Button type="submit" size="sm" disabled={sending || !draft.trim()}>
                <Send className="h-4 w-4" aria-hidden />
                <span className="sr-only">Send</span>
              </Button>
            </form>
          </div>
        </div>
      ) : null}

      {insights?.weakSubjects?.length ? (
        <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-muted">
          <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden />
          Rebuilding your plan keeps anything you have already finished.
        </p>
      ) : null}
    </section>
  );
}
