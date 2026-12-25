"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Button,
  Badge,
  Modal,
  Field,
  Input,
  Textarea,
  Select,
  Alert,
  EmptyState,
  Tabs,
  Avatar,
} from "@/components/ui";
import { relativeTime, colourFor } from "@/lib/utils";
import { Users, Plus, LogIn, Radio, Lock, Globe, ArrowRight, CheckCircle2, GraduationCap } from "lucide-react";

type MyRoom = {
  id: string;
  name: string;
  code: string;
  role: string;
  subject_name: string | null;
  exam_name: string | null;
  participant_count: number;
  last_message_at: string | null;
  last_message: string | null;
};

type PublicRoom = {
  id: string;
  name: string;
  code: string;
  subject_name: string | null;
  exam_name: string | null;
  participant_count: number;
  owner_name: string;
  created_at: string;
};

type AiClass = {
  id: string;
  roomId: string;
  subjectName: string;
  topic: string;
  teacherName: string;
  startsAt: string;
  status: string;
};

export function RoomsClient({ displayName }: { displayName: string }) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"mine" | "discover">("mine");
  const [mine, setMine] = React.useState<MyRoom[]>([]);
  const [pub, setPub] = React.useState<PublicRoom[]>([]);
  const [classes, setClasses] = React.useState<AiClass[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [joinOpen, setJoinOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([
        fetch("/api/rooms?scope=mine").then((r) => r.json()),
        fetch("/api/rooms?scope=public").then((r) => r.json()),
        fetch("/api/ai-classes").then((r) => r.json().catch(() => ({ classes: [] }))),
      ]);
      setClasses(Array.isArray(c?.classes) ? c.classes : []);
      setMine(a.rooms ?? []);
      setPub(b.rooms ?? []);
    } catch {
      setError("Could not load rooms. Check your connection.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Study rooms</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Study live with friends — shared chat, whiteboard and question solving in real time.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setJoinOpen(true)} icon={<LogIn className="h-4 w-4" />}>
            Join with code
          </Button>
          <Button onClick={() => setCreateOpen(true)} icon={<Plus className="h-4 w-4" />}>
            Create room
          </Button>
        </div>
      </div>

      {error ? (
        <div className="mt-4">
          <Alert onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      ) : null}

      {classes.length > 0 ? (
        <section className="mt-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">
            <GraduationCap className="h-4 w-4 text-accent" aria-hidden />
            AI teacher classes — live and upcoming
          </h2>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {classes.slice(0, 4).map((c) => {
              const live = c.status === "live";
              const startsAt = c.startsAt ? new Date(c.startsAt.replace(" ", "T") + "Z") : null;
              const validStart = startsAt && !Number.isNaN(startsAt.getTime()) ? startsAt : null;
              const when = live
                ? "Live now"
                : validStart
                  ? `Starts ${validStart.toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: "Africa/Lagos",
                    })}`
                  : "Schedule to be confirmed";
              return (
                <Link
                  key={c.id}
                  href={`/rooms/${c.roomId}`}
                  className="group flex items-start gap-3 rounded-card border border-accent/40 bg-accent/5 p-4 transition-colors hover:border-accent"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white">
                    <GraduationCap className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{c.subjectName}</span>
                      {live ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold uppercase text-danger">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-danger" aria-hidden />
                          Live
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-ink-muted">{when} (Nigeria)</span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-ink-muted">{c.topic}</span>
                    <span className="mt-1 block text-xs text-ink-faint">{c.teacherName} · AI teacher</span>
                  </span>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-accent" aria-hidden />
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="mt-5">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "mine", label: "My rooms", count: mine.length },
            { id: "discover", label: "Public rooms", count: pub.length },
          ]}
        />
      </div>

      {loading ? (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-28 rounded-card" />
          ))}
        </div>
      ) : tab === "mine" ? (
        mine.length === 0 ? (
          <EmptyState
            className="mt-4"
            icon={<Users className="h-5 w-5" />}
            title="You haven't joined a room yet"
            description="Create a private room and share the 6-digit code, or jump into a public one."
            action={
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  Create a room
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setTab("discover")}>
                  Browse public rooms
                </Button>
              </div>
            }
          />
        ) : (
          <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {mine.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/rooms/${r.id}`}
                  className="card card-hover group flex h-full flex-col p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-[9px] text-sm font-bold text-white"
                      style={{ background: colourFor(r.id) }}
                      aria-hidden
                    >
                      {r.name.slice(0, 1).toUpperCase()}
                    </span>
                    <Badge tone={r.role === "owner" ? "primary" : "neutral"}>
                      {r.role === "owner" ? "Host" : r.role === "moderator" ? "Mod" : "Member"}
                    </Badge>
                  </div>
                  <h3 className="mt-3 truncate text-sm font-semibold">{r.name}</h3>
                  <p className="mt-0.5 truncate text-xs text-ink-muted">
                    {r.exam_name ?? "General"}
                    {r.subject_name ? ` · ${r.subject_name}` : ""}
                  </p>
                  <p className="mt-2 line-clamp-1 flex-1 text-xs text-ink-muted">
                    {r.last_message ?? "No messages yet"}
                  </p>
                  <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[0.6875rem] text-ink-muted">
                    <span className="flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" aria-hidden />
                      {r.participant_count}
                    </span>
                    <span>{r.last_message_at ? relativeTime(r.last_message_at) : "new"}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : pub.length === 0 ? (
        <EmptyState
          className="mt-4"
          icon={<Radio className="h-5 w-5" />}
          title="No public rooms right now"
          description="Be the first — create a room and publish it so others can find you."
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create public room
            </Button>
          }
        />
      ) : (
        <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          {pub.map((r) => (
            <li key={r.id} className="card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{r.name}</h3>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    hosted by {r.owner_name}
                    {r.subject_name ? ` · ${r.subject_name}` : ""}
                  </p>
                </div>
                <Badge tone="accent">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                  {r.participant_count} live
                </Badge>
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[0.6875rem] text-ink-muted">Code {r.code}</span>
                <Button size="sm" variant="secondary" onClick={() => router.push(`/rooms/${r.id}`)}>
                  Join
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <CreateRoomModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => router.push(`/rooms/${id}`)}
        displayName={displayName}
      />
      <JoinRoomModal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        onJoined={(id) => router.push(`/rooms/${id}`)}
      />
    </div>
  );
}

/* --------------------------------------------------------------- create modal */

function CreateRoomModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  displayName: string;
}) {
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [visibility, setVisibility] = React.useState<"private" | "public">("private");
  const [examId, setExamId] = React.useState("");
  const [exams, setExams] = React.useState<{ id: string; name: string }[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setVisibility("private");
    setError(null);
    fetch("/api/exams")
      .then((r) => r.json())
      .then((d) => setExams((d.exams ?? []).map((e: { id: string; name: string }) => ({ id: e.id, name: e.name }))))
      .catch(() => {});
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description || undefined,
          visibility,
          examId: examId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not create the room.");
        setLoading(false);
        return;
      }
      onCreated(data.room.id);
    } catch {
      setError("Network problem — try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a study room"
      description="You'll be the host. Share the code so friends can join instantly."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} disabled={name.trim().length < 3}>
            Create room
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert onDismiss={() => setError(null)}>{error}</Alert> : null}

        <Field label="Room name" htmlFor="room-name" hint="e.g. Physics midnight crew">
          <Input
            id="room-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Physics midnight crew"
            maxLength={80}
            required
          />
        </Field>

        <Field label="Description (optional)" htmlFor="room-desc">
          <Textarea
            id="room-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What are you working on together?"
            maxLength={300}
            rows={2}
          />
        </Field>

        <Field label="Examination (optional)" htmlFor="room-exam">
          <Select id="room-exam" value={examId} onChange={(e) => setExamId(e.target.value)}>
            <option value="">No specific exam</option>
            {exams.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
        </Field>

        <fieldset>
          <legend className="label">Who can join?</legend>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
            {[
              { id: "private", label: "Private", note: "Only people with the code", icon: Lock },
              { id: "public", label: "Public", note: "Listed for anyone to discover", icon: Globe },
            ].map((v) => {
              const active = visibility === v.id;
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setVisibility(v.id as "private" | "public")}
                  aria-pressed={active}
                  className={`rounded-control border px-3.5 py-3 text-left transition-all ${
                    active ? "border-primary bg-primary-soft" : "border-line bg-surface hover:border-line-strong"
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <Icon className={`h-4 w-4 ${active ? "text-primary" : "text-ink-muted"}`} aria-hidden />
                    {v.label}
                  </span>
                  <span className="mt-0.5 block text-[0.6875rem] text-ink-muted">{v.note}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- join modal */

function JoinRoomModal({
  open,
  onClose,
  onJoined,
}: {
  open: boolean;
  onClose: () => void;
  onJoined: (id: string) => void;
}) {
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setCode("");
      setError(null);
    }
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim().toUpperCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not find that room.");
        setLoading(false);
        return;
      }
      onJoined(data.roomId);
    } catch {
      setError("Network problem — try again.");
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Join with a room code"
      description="Ask the host for their 6-digit code."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} disabled={code.trim().length < 4}>
            Join room
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        {error ? (
          <div className="mb-3">
            <Alert onDismiss={() => setError(null)}>{error}</Alert>
          </div>
        ) : null}
        <Field label="Room code" htmlFor="join-code" hint="Letters and numbers, e.g. K7M2QX">
          <Input
            id="join-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="K7M2QX"
            maxLength={12}
            className="text-center font-mono text-lg tracking-[0.3em]"
            autoComplete="off"
            autoFocus
          />
        </Field>
      </form>
    </Modal>
  );
}
