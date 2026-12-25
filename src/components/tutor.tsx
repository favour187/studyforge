"use client";

import * as React from "react";
import Link from "next/link";
import { Avatar, Badge, Button, Alert, Spinner } from "@/components/ui";
import { cn, relativeTime } from "@/lib/utils";
import { Send, Sparkles, Plus, MessageSquare, Trash2, Lightbulb, ArrowRight } from "lucide-react";

type Message = { id: string; role: string; content: string; created_at?: string };
type Conversation = { id: string; title: string; context_type: string; updated_at: string; message_count: number };

const QUICK_PROMPTS = [
  "Give me a hint without the answer",
  "Explain this step by step",
  "Why is my answer wrong?",
  "What topic should I revise from this?",
];

/**
 * Minimal, dependency-free markdown-ish renderer:
 * **bold**, *italic*, `code`, numbered/bulleted lists, line breaks.
 */
function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n/);
  return (
    <div className="prose-lite text-sm leading-relaxed">
      {blocks.map((line, i) => {
        const numbered = /^\s*\d+\.\s/.test(line);
        const bulleted = /^\s*[-•*]\s/.test(line);
        const content = renderInline(line);
        if (!line.trim()) return <div key={i} className="h-2" aria-hidden />;
        if (numbered || bulleted) {
          return (
            <div key={i} className="flex gap-2 py-0.5">
              <span className="shrink-0 text-ink-muted">{numbered ? line.match(/^\s*(\d+\.)/)![1] : "•"}</span>
              <span>{renderInline(line.replace(/^\s*(\d+\.|[-•*])\s/, ""))}</span>
            </div>
          );
        }
        return <p key={i} className="py-0.5">{content}</p>;
      })}
    </div>
  );
}

function renderInline(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith("**")) parts.push(<strong key={k++}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) parts.push(<code key={k++}>{token.slice(1, -1)}</code>);
    else parts.push(<em key={k++}>{token.slice(1, -1)}</em>);
    last = m.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function TutorClient({
  initialQuestionId,
  level,
}: {
  initialQuestionId: string | null;
  level: string | null;
}) {
  const [conversations, setConversations] = React.useState<Conversation[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<Message[]>([]);
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<{ provider: string; configured: boolean; fallback: string } | null>(null);
  const [question, setQuestion] = React.useState<{
    id: string;
    stem: string;
    subject: string;
    topic: string | null;
  } | null>(null);
  const [listOpen, setListOpen] = React.useState(false);
  const bottomRef = React.useRef<HTMLDivElement>(null);

  // Load conversation list + status
  React.useEffect(() => {
    fetch("/api/tutor/messages")
      .then((r) => r.json())
      .then((d) => {
        setConversations(d.conversations ?? []);
        if (d.status) setStatus(d.status);
      })
      .catch(() => {});
  }, []);

  // Load a linked question (from results/bookmarks)
  React.useEffect(() => {
    if (!initialQuestionId) return;
    fetch(`/api/questions/${initialQuestionId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.question) {
          setQuestion({
            id: d.question.id,
            stem: d.question.stem,
            subject: d.question.subjectName,
            topic: d.question.topicName,
          });
          setMessages((m) =>
            m.length === 0
              ? [
                  {
                    id: "sys",
                    role: "assistant",
                    content: `I've got the question in front of me. What would you like — a **hint**, a full **step-by-step explanation**, or should I check **why your answer was wrong**?`,
                  },
                ]
              : m,
          );
        }
      })
      .catch(() => {});
  }, [initialQuestionId]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function loadConversation(id: string) {
    setActiveId(id);
    setError(null);
    try {
      const res = await fetch(`/api/tutor/conversations/${id}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      setMessages(d.messages ?? []);
      setListOpen(false);
    } catch {
      setError("Could not load that conversation.");
    }
  }

  async function send(text?: string) {
    const body = (text ?? draft).trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    setDraft("");

    const tempId = `t${Date.now()}`;
    setMessages((m) => [...m, { id: tempId, role: "user", content: body }]);

    try {
      const res = await fetch("/api/tutor/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeId,
          message: body,
          questionId: question?.id ?? initialQuestionId,
          contextType: question ? "question" : "tutor",
          level,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "The tutor could not reply. Try again.");
        setMessages((m) => m.filter((x) => x.id !== tempId));
        setDraft(body);
        return;
      }
      if (!activeId) {
        setActiveId(data.conversationId);
        setConversations((c) => [
          {
            id: data.conversationId,
            title: body.slice(0, 60),
            context_type: question ? "question" : "tutor",
            updated_at: new Date().toISOString(),
            message_count: 2,
          },
          ...c,
        ]);
      }
      setMessages((m) => [
        ...m,
        { id: `a${Date.now()}`, role: "assistant", content: data.reply, created_at: new Date().toISOString() },
      ]);
      if (data.status) setStatus(data.status);
    } catch {
      setError("Network problem — your message wasn't sent.");
      setMessages((m) => m.filter((x) => x.id !== tempId));
      setDraft(body);
    } finally {
      setSending(false);
    }
  }

  async function newChat() {
    setActiveId(null);
    setMessages([]);
    setError(null);
    setListOpen(false);
  }

  const showWelcome = messages.length === 0;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">AI Tutor</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Hints before answers. Steps before shortcuts. Ask about any question you&apos;re stuck on.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setListOpen((v) => !v)} className="lg:hidden">
            <MessageSquare className="h-4 w-4" aria-hidden />
            History
          </Button>
          <Button size="sm" onClick={newChat} icon={<Plus className="h-4 w-4" />}>
            New chat
          </Button>
        </div>
      </div>

      {status && !status.configured ? (
        <div className="mt-4">
          <Alert tone="info" title="Running in built-in mode">
            The tutor is teaching from StudyForge&apos;s question bank — no API key needed. Add a free
            <code className="mx-1 rounded bg-white/70 px-1">GROQ_API_KEY</code>
            to unlock full conversational AI. It switches over automatically, no code changes.
          </Alert>
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[260px_1fr]">
        {/* history */}
        <aside className={cn("lg:block", listOpen ? "block" : "hidden")}>
          <div className="rounded-card border border-line bg-surface p-3">
            <div className="flex items-center justify-between px-1 pb-2">
              <h2 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-muted">
                Conversations
              </h2>
              <span className="text-[0.6875rem] text-ink-faint">{conversations.length}</span>
            </div>
            {conversations.length === 0 ? (
              <p className="px-1 py-3 text-xs text-ink-muted">Nothing yet — ask your first question.</p>
            ) : (
              <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto scroll-thin">
                {conversations.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => loadConversation(c.id)}
                      className={cn(
                        "w-full truncate rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                        activeId === c.id
                          ? "bg-primary-soft font-medium text-primary"
                          : "text-ink-muted hover:bg-canvas hover:text-ink",
                      )}
                      title={c.title}
                    >
                      {c.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* chat */}
        <section className="flex min-h-[70vh] flex-col overflow-hidden rounded-card border border-line bg-surface">
          {question && (
            <div className="border-b border-line bg-secondary-soft px-4 py-3">
              <p className="flex items-center gap-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-secondary">
                <Lightbulb className="h-3.5 w-3.5" aria-hidden />
                About this question · {question.subject}
                {question.topic ? ` · ${question.topic}` : ""}
              </p>
              <p className="mt-1.5 line-clamp-3 text-sm font-medium leading-snug">{question.stem}</p>
              <Link
                href={`/bookmarks`}
                className="mt-1 inline-block text-[0.6875rem] font-medium text-secondary hover:underline"
              >
                Open in bookmarks →
              </Link>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 scroll-thin">
            {showWelcome ? (
              <div className="mx-auto max-w-lg py-6 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-secondary-soft text-secondary">
                  <Sparkles className="h-6 w-6" aria-hidden />
                </span>
                <h2 className="mt-4 text-lg font-semibold">What are you stuck on?</h2>
                <p className="mt-1.5 text-sm text-ink-muted">
                  Pick a question from any result screen, or just ask. I&apos;ll guide you rather than
                  hand over the answer.
                </p>
                <div className="mt-5 grid gap-2 text-left">
                  {QUICK_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => send(p)}
                      className="group flex items-center justify-between rounded-control border border-line px-3.5 py-2.5 text-sm transition-colors hover:border-secondary hover:bg-secondary-soft"
                    >
                      {p}
                      <ArrowRight className="h-3.5 w-3.5 text-ink-faint transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {messages.map((m) =>
                  m.role === "user" ? (
                    <div key={m.id} className="flex justify-end">
                      <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-white">
                        <span className="whitespace-pre-wrap break-words">{m.content}</span>
                      </div>
                    </div>
                  ) : (
                    <div key={m.id} className="flex gap-3">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-secondary">
                        <Sparkles className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-line bg-canvas px-4 py-3">
                        <RichText text={m.content} />
                      </div>
                    </div>
                  ),
                )}
                {sending ? (
                  <div className="flex gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-secondary">
                      <Sparkles className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="rounded-2xl rounded-tl-sm border border-line bg-canvas px-4 py-3">
                      <Spinner label="Thinking…" />
                    </div>
                  </div>
                ) : null}
                <div ref={bottomRef} />
              </div>
            )}
          </div>

          {error ? (
            <div className="px-4 pb-2">
              <Alert onDismiss={() => setError(null)}>{error}</Alert>
            </div>
          ) : null}

          <div className="border-t border-line p-3">
            <div className="flex items-end gap-2">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                maxLength={4000}
                placeholder="Ask a question… (Enter to send)"
                aria-label="Message the tutor"
                className="field max-h-32 min-h-[46px] flex-1 resize-none py-2.5 text-sm"
              />
              <Button
                onClick={() => void send()}
                disabled={!draft.trim() || sending}
                aria-label="Send"
                className="h-[46px] px-3.5"
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-ink-muted">
              <span>
                Model:{" "}
                <span className="font-medium text-ink">
                  {status?.configured ? status.provider : "built-in tutor"}
                </span>
              </span>
              <span>·</span>
              <span>Answers adapt to your level</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
