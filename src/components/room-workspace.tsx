"use client";

import * as React from "react";
import Link from "next/link";
import { sendRealtime, subscribeRealtime, useRealtimeStatus } from "@/lib/realtime-client";
import type { RoomMessage, RoomState, ServerMessage, WriteAccess } from "@/realtime/types";
import { useRoomAudio } from "@/lib/room-audio";
import { Mic, MicOff, Volume2, VolumeX, GraduationCap, RotateCcw } from "lucide-react";
import { Whiteboard } from "@/components/whiteboard";
import { Avatar, Badge, Button, Modal, Alert, Spinner } from "@/components/ui";
import { cn, relativeTime } from "@/lib/utils";
import {
  Send,
  Sparkles,
  Users,
  Copy,
  Check,
  X,
  MessageSquare,
  PenTool,
  Target,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";

type Tab = "board" | "chat" | "people";

export function RoomWorkspace({
  roomId,
  initialState,
  canChat,
  isHost,
  currentUserId,
  roomCode,
  aiClass,
}: {
  roomId: string;
  initialState: RoomState;
  /** Members may chat; drawing is gated separately by `writeAccess`. */
  canChat: boolean;
  /** Host or moderator — may approve drawing requests. */
  isHost: boolean;
  currentUserId: string;
  roomCode: string;
  /** Set when this room is a live AI teacher class. */
  aiClass?: { teacherName: string; subjectName: string; topic: string; status: string } | null;
}) {
  const ai = aiClass ?? null;
  const status = useRealtimeStatus();
  const [state, setState] = React.useState<RoomState>(initialState);
  const [tab, setTab] = React.useState<Tab>("board");
  const [sideTab, setSideTab] = React.useState<"chat" | "people">("chat");
  const [copied, setCopied] = React.useState(false);
  const [focusOpen, setFocusOpen] = React.useState(false);
  const [degraded, setDegraded] = React.useState(false);
  const [askSent, setAskSent] = React.useState(false);
  /** Feedback for drawing requests (server rejections, join progress). */
  const [drawNotice, setDrawNotice] = React.useState<string | null>(null);
  const [teaching, setTeaching] = React.useState<{ heading: string; speech: string; position: number } | null>(null);
  const [classLive, setClassLive] = React.useState(ai?.status === "live");
  const [replaying, setReplaying] = React.useState(false);
  const [replayError, setReplayError] = React.useState<string | null>(null);
  /** Desktop only — collapse the chat to give the board the full width. */
  const [sidebarOpen, setSidebarOpen] = React.useState(true);

  const live = status === "open";

  /** What I may do on the board right now. */
  const me = state.participants.find((p) => p.userId === currentUserId);
  const myWriteAccess: WriteAccess = isHost || (me && me.role !== "participant")
    ? "granted"
    : (me?.writeAccess ?? "none");
  const canDraw = myWriteAccess === "granted";
  /** Host sees everyone who is waiting on an answer. */
  const pendingWriters = isHost
    ? state.participants.filter((p) => p.writeAccess === "requested")
    : [];

  const onlineIds = state.participants.filter((p) => p.online).map((p) => p.userId);
  const voice = useRoomAudio(roomId, currentUserId, onlineIds);

  /** The teacher's voice — prefer a Nigerian English device voice. */
  const speak = React.useCallback((text: string) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const score = (v: SpeechSynthesisVoice) => {
      const n = `${v.name} ${v.lang}`.toLowerCase();
      if (n.includes("en-ng") || n.includes("nigeria")) return 100;
      if (n.includes("en-gh") || n.includes("en-ke") || n.includes("en-za")) return 70;
      if (n.includes("en-gb") || n.includes("british")) return 50;
      return 10;
    };
    const v = [...voices].sort((a, b) => score(b) - score(a))[0];
    if (v) u.voice = v;
    u.lang = v?.lang || "en-NG";
    u.rate = 0.97;
    window.speechSynthesis.speak(u);
  }, []);

  // ------------------------------------------------------------ live updates
  React.useEffect(() => {
    const off = subscribeRealtime((msg: ServerMessage) => {
      switch (msg.t) {
        case "subscribed":
          if (msg.state.roomId === roomId) setState(msg.state);
          break;

        case "chat": {
          if (msg.room !== roomId) break;
          setState((prev) => {
            // Drop our optimistic copy (matched by tempId), then append if new
            const messages = prev.messages.filter(
              (m) => !(msg.message.tempId && m.id === msg.message.tempId),
            );
            if (messages.some((m) => m.id === msg.message.id)) return prev;
            return { ...prev, messages: [...messages, msg.message] };
          });
          break;
        }

        case "presence":
          if (msg.room !== roomId) break;
          setState((prev) => ({ ...prev, participants: msg.participants }));
          break;

        case "wb_op": {
          if (msg.room !== roomId) break;
          setState((prev) => {
            if (prev.whiteboard.some((o) => o.seq === msg.op.seq)) return prev;
            const cleaned = prev.whiteboard.filter(
              (o) => !(o.id === msg.op.id && Number.isFinite(o.seq) === false),
            );
            return { ...prev, whiteboard: [...cleaned, msg.op].sort((a, b) => a.seq - b.seq) };
          });
          break;
        }

        case "focus":
          if (msg.room !== roomId) break;
          setState((prev) => ({
            ...prev,
            focusedQuestionId: msg.questionId,
            focusedQuestion: msg.question ?? null,
          }));
          break;

        case "teacher_segment": {
          if (msg.room !== roomId) break;
          setTeaching({ heading: msg.heading, speech: msg.speech, position: msg.position });
          setClassLive(true);
          speak(msg.speech);
          // subtle transcript line so the class is readable, not chat-driven
          setState((prev) => ({
            ...prev,
            messages: [
              ...prev.messages,
              {
                id: `ai-${msg.classId}-${msg.position}-${Date.now()}`,
                roomId,
                userId: null,
                displayName: msg.teacherName,
                avatarUrl: null,
                kind: "system",
                body: msg.speech.slice(0, 400),
                payload: { aiTeacher: true },
                createdAt: new Date().toISOString(),
              } satisfies RoomMessage,
            ],
          }));
          break;
        }

        case "class_started": {
          if (msg.room !== roomId) break;
          setClassLive(true);
          setTeaching(null);
          speak(`${msg.teacherName} is here. Today's class: ${msg.topic}. Listen well.`);
          break;
        }

        case "class_ended": {
          if (msg.room !== roomId) break;
          setClassLive(false);
          setTeaching(null);
          if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
          setState((prev) => ({
            ...prev,
            messages: [
              ...prev.messages,
              {
                id: `ai-end-${msg.classId}`,
                roomId,
                userId: null,
                displayName: "AI Teacher",
                avatarUrl: null,
                kind: "system",
                body: "Class ended. Replay the board, or ask more questions in chat.",
                payload: { aiTeacher: true },
                createdAt: new Date().toISOString(),
              } satisfies RoomMessage,
            ],
          }));
          break;
        }

        case "error": {
          // Server rejections (e.g. asking to draw before joining) used to be
          // dropped silently, which left the "Ask to draw" button looking dead.
          if (msg.code === "forbidden" || msg.code === "bad_op" || msg.code === "not_found") {
            setDrawNotice(msg.message);
            setAskSent(false);
          }
          break;
        }

        case "write_access": {
          if (msg.room !== roomId) break;
          setState((prev) => ({
            ...prev,
            participants: prev.participants.map((p) =>
              p.userId === msg.userId ? { ...p, writeAccess: msg.access } : p,
            ),
          }));
          // If the host answered *my* request, drop the "waiting" banner.
          if (msg.userId === currentUserId && (msg.access === "granted" || msg.access === "denied")) {
            setAskSent(false);
          }
          break;
        }
      }
    });
    return off;
  }, [roomId, currentUserId]);

  // Subscribe while mounted (also re-subscribes automatically after reconnect)
  React.useEffect(() => {
    sendRealtime({ t: "subscribe", room: roomId });
    return () => {
      sendRealtime({ t: "unsubscribe", room: roomId });
    };
  }, [roomId]);

  // Degraded mode: WebSocket down → refresh state over REST every 8s
  React.useEffect(() => {
    if (live) {
      setDegraded(false);
      return;
    }
    let cancelled = false;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/rooms/state?roomId=${roomId}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.state) {
          setState(data.state);
          setDegraded(true);
        }
      } catch {
        /* still offline */
      }
    }, 8000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [live, roomId]);

  /** Messages arriving over REST (AI recap) — the socket path dedupes by id. */
  const appendChatMessage = React.useCallback((message: RoomMessage) => {
    setState((prev) =>
      prev.messages.some((m) => m.id === message.id)
        ? prev
        : { ...prev, messages: [...prev.messages, message] },
    );
  }, []);

  // ------------------------------------------------------------- chat send
  const sendMessage = React.useCallback(
    (body: string) => {
      const tempId = `t${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
      const optimistic: RoomMessage = {
        id: tempId,
        roomId,
        userId: currentUserId,
        displayName: "You",
        avatarUrl: null,
        kind: "text",
        body,
        payload: {},
        createdAt: new Date().toISOString(),
        tempId,
      };
      setState((prev) => ({ ...prev, messages: [...prev.messages, optimistic] }));
      const ok = sendRealtime({ t: "chat", room: roomId, body, tempId, kind: "text" });
      if (!ok) {
        // Roll back so the user can retry
        setState((prev) => ({ ...prev, messages: prev.messages.filter((m) => m.id !== tempId) }));
        return false;
      }
      return true;
    },
    [roomId, currentUserId],
  );

  // After joining from the board, send the drawing request automatically.
  React.useEffect(() => {
    if (!me || canDraw) return;
    const key = `sf-ask-draw:${roomId}`;
    if (sessionStorage.getItem(key)) {
      sessionStorage.removeItem(key);
      void askWrite();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.userId]);

  /** Ask the host for permission to draw. Idempotent — the server ignores repeats. */
  async function askWrite() {
    // Viewers of a public room are not members yet, so the server would reject
    // the request. Join first (same as the room list does), then ask.
    if (!me) {
      setDrawNotice(null);
      try {
        const res = await fetch("/api/rooms/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: roomCode }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setDrawNotice(data.error ?? "Could not join this room.");
          return;
        }
        if (data.pending) {
          setDrawNotice("Your request to join is waiting for the host. You can ask to draw once you are in.");
          return;
        }
        // Reload so the board picks up my membership, then ask automatically.
        sessionStorage.setItem(`sf-ask-draw:${roomId}`, "1");
        window.location.reload();
      } catch {
        setDrawNotice("Network problem. Check your connection and try again.");
      }
      return;
    }
    setDrawNotice(null);
    if (!sendRealtime({ t: "ask_write", room: roomId })) {
      setDrawNotice("Not connected yet. Try again in a moment.");
      return;
    }
    setAskSent(true);
    // Optimistic: flip to `requested` so the button swaps straight away.
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.userId === currentUserId ? { ...p, writeAccess: "requested" as WriteAccess } : p,
      ),
    }));
  }

  function answerWrite(userId: string, access: "granted" | "denied") {
    sendRealtime({ t: "set_write", room: roomId, userId, access });
  }

  function invite() {
    const url = `${window.location.origin}/rooms/${roomId}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  }

  const mobileShowAside = tab === "chat" || tab === "people";
  const effectiveSide: "chat" | "people" = tab === "people" ? "people" : tab === "chat" ? "chat" : sideTab;

  async function replayClass() {
    setReplaying(true);
    setReplayError(null);
    try {
      const res = await fetch("/api/ai-classes/replay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ roomId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setReplayError(data.error ?? "Could not start the replay — try again.");
        setReplaying(false);
        return;
      }
      // class_started arrives over the socket and lights the banner.
    } catch {
      setReplayError("Network problem — check your connection and try again.");
    }
    setReplaying(false);
  }

  return (
    <div className="mx-auto max-w-[1500px]">
      {ai?.status === "ended" && !classLive && !teaching && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
            <RotateCcw className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">
              {ai.subjectName} — {ai.topic}
            </span>
            <span className="mt-0.5 block text-xs text-ink-muted">
              This class has ended. Replay it and the teacher teaches it again — speaking and writing on the board,
              live.
            </span>
            {replayError ? <span className="mt-1 block text-xs text-danger">{replayError}</span> : null}
          </span>
          <Button size="sm" onClick={replayClass} loading={replaying}>
            <RotateCcw className="h-4 w-4" aria-hidden />
            Replay lesson
          </Button>
        </div>
      )}
      {(classLive || teaching) && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-accent/40 bg-accent/5 p-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white">
            <GraduationCap className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{ai?.teacherName ?? "AI Teacher"} is teaching</span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
                {teaching ? `Part ${teaching.position} · ${teaching.heading}` : classLive ? "Class in progress" : ""}
              </span>
            </span>
            {teaching ? (
              <span className="mt-0.5 block truncate text-xs text-ink-muted">{teaching.speech.slice(0, 140)}…</span>
            ) : ai ? (
              <span className="mt-0.5 block text-xs text-ink-muted">
                {ai.subjectName} · {ai.topic} — the teacher speaks and writes on the board. Ask questions in chat; she
                answers out loud.
              </span>
            ) : null}
          </span>
        </div>
      )}
      {voice.needListen ? (
        <button type="button" className="btn btn-secondary btn-sm w-full" onClick={voice.armPlayback}>
          <Volume2 className="h-4 w-4" aria-hidden />
          Tap to hear the room
        </button>
      ) : null}
      {voice.error ? (
        <p className="text-xs text-danger">{voice.error}</p>
      ) : null}

      {/* ---------------------------------------------------------- header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Link href="/rooms" className="text-sm font-medium text-ink-muted hover:text-ink">
            ← Study rooms
          </Link>
          <h1 className="mt-1 truncate text-xl font-semibold">{state.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-medium",
                live ? "text-success" : "text-warning",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  live ? "animate-pulse bg-success" : "bg-warning",
                )}
                aria-hidden
              />
              {live ? "Live" : "Reconnecting…"}
            </span>
            <span className="text-xs text-ink-muted">
              {state.participants.filter((p) => p.online).length} online
            </span>
            <span className="hidden text-xs text-ink-muted sm:inline">
              · code <span className="font-mono font-semibold text-ink">{roomCode}</span>
            </span>
            {state.focusedQuestion ? (
              <Badge tone="secondary">
                <Target className="h-3 w-3" aria-hidden />
                Focus question
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Room voice — every room supports talking */ }
          <div className="flex items-center gap-1.5">
            {!voice.joined ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={voice.join}
                disabled={voice.joining}
                title="Join room voice — talk and listen"
              >
                <Mic className="h-4 w-4" aria-hidden />
                {voice.joining ? "Connecting…" : "Join voice"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={cn("btn btn-sm", voice.muted ? "btn-secondary" : "btn-primary")}
                  onClick={voice.toggleMute}
                  title={voice.muted ? "Unmute my microphone" : "Mute my microphone"}
                >
                  {voice.muted ? <MicOff className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
                  {voice.muted ? "Muted" : "Mic on"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={voice.leave}
                  title="Leave room voice"
                >
                  <VolumeX className="h-4 w-4" aria-hidden />
                  Leave
                </button>
              </>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={() => setFocusOpen(true)} disabled={!isHost}>
            <Target className="h-4 w-4" aria-hidden />
            Focus question
          </Button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={invite}>
            {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Invite"}
          </button>
          {/* Laptop only: swap the chat out to give the board the full width. */}
          <button
            type="button"
            className="btn btn-secondary btn-sm hidden lg:inline-flex"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-pressed={sidebarOpen}
            title={sidebarOpen ? "Hide chat" : "Show chat"}
          >
            {sidebarOpen ? (
              <PanelRightClose className="h-4 w-4" aria-hidden />
            ) : (
              <PanelRightOpen className="h-4 w-4" aria-hidden />
            )}
            {sidebarOpen ? "Hide chat" : "Show chat"}
          </button>
        </div>
      </div>

      {degraded && !live ? (
        <div className="mt-3">
          <Alert tone="warning" title="Live sync is reconnecting">
            Chat and board are refreshing every few seconds instead of instantly. They switch back to
            real time automatically once reconnected.
          </Alert>
        </div>
      ) : null}

      {/* ---------------------------------------------------- mobile tabs */}
      <div className="mt-4 flex gap-1 rounded-control border border-line bg-canvas p-1 lg:hidden">
        {(
          [
            { id: "board", label: "Board", icon: PenTool },
            { id: "chat", label: "Chat", icon: MessageSquare },
            { id: "people", label: "People", icon: Users },
          ] as { id: Tab; label: string; icon: typeof Users }[]
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id !== "board") setSideTab(t.id);
              }}
              aria-pressed={active}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-[7px] py-2 text-sm font-medium transition-colors",
                active ? "bg-surface text-ink shadow-card" : "text-ink-muted",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ------------------------------------------------------ workspace */}
      <div
        className={cn(
          "mt-4 grid gap-4",
          sidebarOpen
            ? "lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]"
            : "lg:grid-cols-1",
        )}
      >
        <section
          className={cn(
            "card overflow-hidden",
            tab === "board" ? "block" : "hidden lg:block",
          )}
          aria-label="Shared whiteboard"
        >
          {/* 100dvh keeps the board inside the phone's visible area once the
              mobile browser chrome is accounted for. */}
          {drawNotice ? (
            <p role="status" className="border-b border-line bg-warning-soft px-4 py-2 text-xs text-warning">
              {drawNotice}
            </p>
          ) : null}
          <div className="flex h-[max(360px,calc(100dvh-16rem))] flex-col lg:h-[calc(100dvh-13.5rem)]">
            <Whiteboard
              roomId={roomId}
              initialOps={state.whiteboard}
              writeAccess={myWriteAccess}
              onAskWrite={askWrite}
            />
          </div>
        </section>

        <aside
          className={cn(
            "flex min-h-[60vh] flex-col overflow-hidden rounded-card border border-line bg-surface lg:min-h-0 lg:h-[calc(100dvh-13.5rem)]",
            mobileShowAside ? "flex" : "hidden lg:flex",
            !sidebarOpen && "lg:hidden",
          )}
          aria-label="Room chat and participants"
        >
          <div className="flex items-center gap-1 border-b border-line px-2 py-2">
            {(["chat", "people"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSideTab(s);
                  setTab(s);
                }}
                aria-pressed={effectiveSide === s}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-[7px] py-1.5 text-sm font-medium transition-colors",
                  effectiveSide === s ? "bg-canvas text-ink" : "text-ink-muted hover:text-ink",
                )}
              >
                {s === "chat" ? <MessageSquare className="h-4 w-4" /> : <Users className="h-4 w-4" />}
                {s === "chat" ? "Chat" : `People (${state.participants.length})`}
              </button>
            ))}
          </div>

          {effectiveSide === "people" ? (
            <PeoplePanel
              participants={state.participants}
              currentUserId={currentUserId}
              isHost={isHost}
              onAnswer={answerWrite}
            />
          ) : (
            <ChatPanel
              roomId={roomId}
              messages={state.messages}
              participants={state.participants}
              focusedQuestion={state.focusedQuestion}
              canSend={canChat}
              degraded={!live}
              appendMessage={appendChatMessage}
              onSend={sendMessage}
              onShowPeople={() => {
                setSideTab("people");
                setTab("people");
              }}
            />
          )}
        </aside>
      </div>

      <FocusModal
        open={focusOpen}
        onClose={() => setFocusOpen(false)}
        roomId={roomId}
        current={state.focusedQuestion}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ chat */

function ChatPanel({
  roomId,
  messages,
  participants,
  focusedQuestion,
  canSend,
  degraded,
  onSend,
  onShowPeople,
  appendMessage,
}: {
  roomId: string;
  messages: RoomMessage[];
  participants: RoomState["participants"];
  focusedQuestion: RoomState["focusedQuestion"];
  canSend: boolean;
  degraded: boolean;
  onSend: (body: string) => boolean;
  onShowPeople: () => void;
  appendMessage: (message: RoomMessage) => void;
}) {
  const [draft, setDraft] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  const [recapping, setRecapping] = React.useState(false);
  const [recapError, setRecapError] = React.useState<string | null>(null);
  const [typing, setTyping] = React.useState<string | null>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const typingTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    const off = subscribeRealtime((msg) => {
      if (msg.t === "typing" && msg.room === roomId) {
        setTyping(msg.displayName);
        if (typingTimer.current) clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => setTyping(null), 2500);
      }
    });
    return () => {
      off();
      if (typingTimer.current) clearTimeout(typingTimer.current);
    };
  }, [roomId]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, focusedQuestion?.id]);

  async function requestRecap() {
    if (recapping) return;
    setRecapping(true);
    setRecapError(null);
    try {
      const res = await fetch(`/api/rooms/${roomId}/ai`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "recap" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: RoomMessage;
        error?: { message?: string };
      };
      if (!res.ok) {
        setRecapError(data.error?.message ?? "The AI could not write a recap right now.");
        return;
      }
      // The live socket usually delivers it first; appendMessage dedupes.
      if (data.message) appendMessage(data.message);
    } catch {
      setRecapError("The AI could not write a recap right now.");
    } finally {
      setRecapping(false);
    }
  }

  function send() {
    const body = draft.trim();
    if (!body) return;
    const ok = onSend(body);
    if (ok) {
      setDraft("");
      setFailed(false);
    } else {
      setFailed(true);
    }
  }

  return (
    <>
      <div className="border-b border-line px-3 py-2">
        <button
          type="button"
          onClick={requestRecap}
          disabled={recapping}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/25 bg-primary-soft px-3 py-2 text-xs font-medium text-primary transition-colors hover:border-primary/45 disabled:opacity-60"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {recapping ? "StudyForge AI is reading the class…" : "AI recap of this class"}
        </button>
        {recapError ? <p className="mt-1 text-[0.6875rem] text-danger">{recapError}</p> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
        {focusedQuestion && (
          <div className="border-b border-line bg-secondary-soft px-4 py-3">
            <p className="flex items-center gap-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-secondary">
              <Target className="h-3.5 w-3.5" aria-hidden />
              Solving together · {focusedQuestion.subjectName}
            </p>
            <p className="mt-1.5 text-sm font-medium leading-snug">{focusedQuestion.stem}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {focusedQuestion.options.map((o) => (
                <span
                  key={o.id}
                  className="rounded border border-secondary/25 bg-surface px-1.5 py-0.5 text-[0.6875rem] text-ink-muted"
                >
                  {o.label}. {o.text.length > 26 ? `${o.text.slice(0, 26)}…` : o.text}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3 px-4 py-4" aria-live="polite">
          {messages.length === 0 ? (
            <div className="mt-8 text-center">
              <p className="text-sm font-medium">No messages yet</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Say hi, drop a question, or work through the focus problem together.
              </p>
            </div>
          ) : (
            messages.map((m) => <ChatBubble key={m.id} message={m} />)
          )}
          {typing ? (
            <p className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span className="flex gap-0.5" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-faint"
                    style={{ animationDelay: `${i * 120}ms` }}
                  />
                ))}
              </span>
              {typing.split(" ")[0]} is typing…
            </p>
          ) : null}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="border-t border-line p-3">
        {failed ? (
          <p className="mb-2 text-xs text-danger">
            Message not sent — connection lost. Press send to retry.
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              sendRealtime({ t: "typing", room: roomId });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={1}
            maxLength={2000}
            disabled={!canSend}
            placeholder={canSend ? "Message the room…" : "Join the room to chat"}
            aria-label="Message the room"
            className="field max-h-28 min-h-[42px] flex-1 resize-none py-2.5 text-sm"
          />
          <Button
            size="sm"
            onClick={send}
            disabled={!draft.trim() || !canSend}
            aria-label="Send message"
            className="h-[42px] px-3"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
        <div className="mt-1.5 flex items-center justify-between">
          <p className="text-[0.6875rem] text-ink-muted">
            {degraded ? (
              <span className="text-warning">Reconnecting — messages may lag</span>
            ) : (
              <>Enter to send · Shift+Enter for a new line</>
            )}
          </p>
          <button
            type="button"
            onClick={onShowPeople}
            className="text-[0.6875rem] font-medium text-primary hover:underline lg:hidden"
          >
            {participants.length} people →
          </button>
        </div>
      </div>
    </>
  );
}

function ChatBubble({ message: m }: { message: RoomMessage }) {
  if (m.kind === "system" && m.payload?.ai) {
    const title = typeof m.payload.title === "string" ? m.payload.title : "StudyForge AI";
    return (
      <div className="rounded-card border border-primary/25 bg-primary-soft p-3">
        <p className="flex items-center gap-1.5 text-[0.6875rem] font-semibold text-primary">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {title} · {relativeTime(m.createdAt)}
        </p>
        <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{m.body}</p>
      </div>
    );
  }
  if (m.kind === "system") {
    return (
      <p className="text-center text-[0.6875rem] text-ink-faint">
        {m.body} · {relativeTime(m.createdAt)}
      </p>
    );
  }
  const own = m.displayName === "You" || Boolean(m.tempId);
  return (
    <div className={cn("flex gap-2.5", own && "flex-row-reverse")}>
      <Avatar name={m.displayName} src={m.avatarUrl} size={30} className="mt-0.5 shrink-0" />
      <div className={cn("min-w-0 max-w-[82%]", own && "text-right")}>
        <p className="text-[0.6875rem] font-medium text-ink-muted">
          {m.displayName} · {relativeTime(m.createdAt)}
        </p>
        <div
          className={cn(
            "mt-1 inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm leading-relaxed",
            own ? "rounded-tr-sm bg-primary-soft" : "rounded-tl-sm bg-canvas",
          )}
        >
          {m.body}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- people */

function PeoplePanel({
  participants,
  currentUserId,
  isHost,
  onAnswer,
}: {
  participants: RoomState["participants"];
  currentUserId: string;
  isHost: boolean;
  onAnswer: (userId: string, access: "granted" | "denied") => void;
}) {
  const online = participants.filter((p) => p.online);
  const offline = participants.filter((p) => !p.online);
  const requests = participants.filter((p) => p.writeAccess === "requested");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 scroll-thin">
      {isHost && requests.length > 0 && (
        <div className="mb-4 rounded-card border border-warning/35 bg-warning-soft p-3">
          <p className="flex items-center gap-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-warning">
            <PenTool className="h-3.5 w-3.5" aria-hidden />
            Draw requests — {requests.length}
          </p>
          <ul className="mt-2 space-y-2">
            {requests.map((p) => (
              <li key={p.userId} className="flex items-center gap-2">
                <Avatar name={p.displayName} src={p.avatarUrl} size={28} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.displayName}</span>
                <Button size="sm" className="h-8 px-2.5 text-xs" onClick={() => onAnswer(p.userId, "granted")}>
                  Allow
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => onAnswer(p.userId, "denied")}
                >
                  Deny
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="px-1 pb-2 text-[0.625rem] font-semibold uppercase tracking-wider text-ink-faint">
        Online — {online.length}
      </p>
      <ul className="space-y-1">
        {participants.filter((p) => p.online).map((p) => (
          <PersonRow key={p.userId} p={p} currentUserId={currentUserId} />
        ))}
        {online.length === 0 ? (
          <li className="px-1 py-2 text-xs text-ink-muted">Nobody is online right now.</li>
        ) : null}
      </ul>

      {offline.length > 0 && (
        <>
          <p className="px-1 pb-2 pt-4 text-[0.625rem] font-semibold uppercase tracking-wider text-ink-faint">
            Offline — {offline.length}
          </p>
          <ul className="space-y-1 opacity-70">
            {offline.map((p) => (
              <PersonRow key={p.userId} p={p} currentUserId={currentUserId} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function PersonRow({
  p,
  currentUserId,
}: {
  p: RoomState["participants"][number];
  currentUserId: string;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-2 py-2",
        p.userId === currentUserId && "bg-primary-soft",
      )}
    >
      <span className="relative shrink-0">
        <Avatar name={p.displayName} src={p.avatarUrl} size={32} />
        <span
          className={cn(
            "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface",
            p.online ? "bg-success" : "bg-line-strong",
          )}
          aria-hidden
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {p.displayName}
          {p.userId === currentUserId ? " (you)" : ""}
        </span>
        <span className="block text-[0.6875rem] capitalize text-ink-muted">
          {p.role}
          {p.role === "participant" && p.writeAccess === "granted" ? " · can draw" : ""}
        </span>
      </span>
      {p.role === "owner" ? <Badge tone="primary">Host</Badge> : null}
      {p.role === "participant" && p.writeAccess === "requested" ? (
        <Badge tone="warning">Asking</Badge>
      ) : null}
      {p.role === "participant" && p.writeAccess === "denied" ? (
        <Badge tone="secondary">View only</Badge>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------ focus modal */

function FocusModal({
  open,
  onClose,
  roomId,
  current,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  current: RoomState["focusedQuestion"];
}) {
  const [questions, setQuestions] = React.useState<
    { id: string; stem: string; subject_name: string; difficulty: string }[]
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    fetch(`/api/rooms/${roomId}/questions`)
      .then((r) => r.json())
      .then((d) => {
        setQuestions(d.questions ?? []);
        setLoading(false);
      })
      .catch(() => {
        setError("Could not load questions.");
        setLoading(false);
      });
  }, [open, roomId]);

  function setFocus(questionId: string | null) {
    sendRealtime({ t: "focus", room: roomId, questionId });
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Focus question"
      description="Pinned above the chat so everyone solves the same problem together."
      size="lg"
      footer={
        current ? (
          <Button variant="danger" onClick={() => setFocus(null)}>
            <X className="h-4 w-4" aria-hidden />
            Clear focus
          </Button>
        ) : null
      }
    >
      {loading ? (
        <div className="flex justify-center py-8">
          <Spinner label="Loading questions…" />
        </div>
      ) : error ? (
        <Alert>{error}</Alert>
      ) : questions.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">
          No questions in this room&apos;s bank yet.
        </p>
      ) : (
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto scroll-thin">
          {questions.map((q) => (
            <li key={q.id}>
              <button
                type="button"
                onClick={() => setFocus(q.id)}
                className="w-full rounded-control border border-line px-3.5 py-3 text-left transition-colors hover:border-primary hover:bg-primary-soft"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{q.subject_name}</Badge>
                  <Badge
                    tone={
                      q.difficulty === "easy"
                        ? "success"
                        : q.difficulty === "hard"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {q.difficulty}
                  </Badge>
                </span>
                <span className="mt-1.5 block text-sm leading-snug">{q.stem}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
