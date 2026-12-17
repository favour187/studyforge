"use client";

import * as React from "react";
import Link from "next/link";
import { Button, ButtonLink, Badge, Alert, Spinner, EmptyState } from "@/components/ui";
import { cn, relativeTime } from "@/lib/utils";
import { Bell, CheckCheck, Megaphone, MessageSquare, Award, Users, Info } from "lucide-react";

type Notification = {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  created_at: string;
  read_at: string | null;
};

const TYPE_ICON: Record<string, { icon: React.ElementType; tone: string }> = {
  welcome: { icon: Info, tone: "text-primary bg-primary-soft" },
  exam_reminder: { icon: Bell, tone: "text-warning bg-warning/15" },
  streak: { icon: Award, tone: "text-success bg-success/15" },
  community_reply: { icon: MessageSquare, tone: "text-accent bg-accent/15" },
  room_invite: { icon: Users, tone: "text-primary bg-primary-soft" },
  announcement: { icon: Megaphone, tone: "text-danger bg-danger/10" },
};

export function NotificationsClient() {
  const [items, setItems] = React.useState<Notification[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/notifications?limit=100");
      const d = await res.json();
      setItems(d.notifications ?? []);
    } catch {
      setError("Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const unread = items.filter((n) => !n.read_at).length;

  async function markAll() {
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    if (res.ok) {
      setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    }
  }

  async function markOne(n: Notification) {
    if (n.read_at) return;
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [n.id] }),
    });
    setItems((prev) =>
      prev.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)),
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {unread > 0 ? (
              <>
                You have <span className="font-semibold text-ink">{unread}</span> unread.
              </>
            ) : (
              "You're all caught up."
            )}
          </p>
        </div>
        {unread > 0 ? (
          <Button variant="secondary" size="sm" onClick={markAll} icon={<CheckCheck className="h-4 w-4" />}>
            Mark all read
          </Button>
        ) : null}
      </div>

      {error ? (
        <div className="mt-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-6">
          <Spinner label="Loading notifications…" />
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Bell className="h-5 w-5" />}
            title="No notifications"
            description="Exam reminders, streak milestones and community replies will land here."
            action={
              <ButtonLink href="/exams" size="sm">
                Find an exam
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {items.map((n) => {
            const meta = TYPE_ICON[n.type] ?? { icon: Bell, tone: "text-ink-muted bg-canvas" };
            const Icon = meta.icon;
            const isUnread = !n.read_at;
            return (
              <li key={n.id}>
                <div
                  className={cn(
                    "flex gap-3 px-4 py-3.5 transition-colors",
                    isUnread && "bg-primary-soft/30",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                      meta.tone,
                    )}
                    aria-hidden
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={cn("text-sm", isUnread ? "font-semibold" : "font-medium")}>
                        {n.title}
                      </p>
                      {isUnread ? <Badge tone="primary">New</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">{n.body}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3">
                      <span className="text-[0.6875rem] text-ink-faint">{relativeTime(n.created_at)}</span>
                      {n.href ? (
                        <Link
                          href={n.href}
                          onClick={() => void markOne(n)}
                          className="text-[0.6875rem] font-medium text-primary hover:underline"
                        >
                          Open →
                        </Link>
                      ) : null}
                      {isUnread ? (
                        <button
                          type="button"
                          onClick={() => void markOne(n)}
                          className="text-[0.6875rem] text-ink-muted hover:text-ink"
                        >
                          Mark read
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
