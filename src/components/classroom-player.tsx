"use client";

import * as React from "react";
import { Button, Alert } from "@/components/ui";
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Volume2, Send, Sparkles, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ClassroomMeta, LessonSegment, ClassroomQuestion } from "@/lib/classrooms";

type Props = {
  classroom: ClassroomMeta;
  segments: LessonSegment[];
  questions: ClassroomQuestion[];
  signedIn: boolean;
};

type QItem = ClassroomQuestion & { pending?: boolean };

/**
 * Pick the most Nigerian-sounding voice the device has. Chrome/Edge on
 * Android/Windows often ship one; anything West/South-African is next
 * best, then British, then any English.
 */
function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const score = (v: SpeechSynthesisVoice): number => {
    const n = `${v.name} ${v.lang}`.toLowerCase();
    if (n.includes("en-ng") || n.includes("nigeria")) return 100;
    if (n.includes("en-gh") || n.includes("en-ke") || n.includes("en-za")) return 70;
    if (n.includes("en-gb") || n.includes("british")) return 50;
    if (n.includes("google")) return 30;
    return 10;
  };
  return en.sort((a, b) => score(b) - score(a))[0] ?? voices[0] ?? null;
}

const estDurationMs = (speech: string) => Math.max(8000, Math.round((speech.length / 15) * 1000));

export function ClassroomPlayer({ classroom, segments, questions, signedIn }: Props) {
  const [idx, setIdx] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [reveal, setReveal] = React.useState(0); // board lines revealed
  const [done, setDone] = React.useState(false);
  const [voiceName, setVoiceName] = React.useState<string | null>(null);
  const [askText, setAskText] = React.useState("");
  const [asking, setAsking] = React.useState(false);
  const [askError, setAskError] = React.useState<string | null>(null);
  const [qlist, setQlist] = React.useState<QItem[]>(questions);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const revealTimer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const seg = segments[idx];
  const boardLines = React.useMemo(() => (seg ? seg.board.split("\n").filter((l) => l.trim().length > 0) : []), [seg]);

  const [voiceIsNG, setVoiceIsNG] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const load = () => {
      const v = pickVoice();
      setVoiceName(v ? v.name : null);
      setVoiceIsNG(Boolean(v && /nigeria|en[-_]ng/i.test(`${v.name} ${v.lang}`)));
    };
    load();
    window.speechSynthesis.onvoiceschanged = load;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const stopEverything = React.useCallback(() => {
    if (revealTimer.current) {
      clearInterval(revealTimer.current);
      revealTimer.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
  }, []);

  // Advance to the next segment when one finishes
  const advance = React.useCallback(() => {
    stopEverything();
    setPlaying(false);
    setIdx((i) => {
      if (i + 1 >= segments.length) {
        setDone(true);
        return i;
      }
      return i + 1;
    });
    setReveal(0);
  }, [segments.length, stopEverything]);

  // Start the current segment (recorded audio OR the device's voice)
  const playSegment = React.useCallback(
    (segment: LessonSegment, lines: number) => {
      const totalMs = segment.audio_url ? segment.duration_ms : estDurationMs(segment.speech);

      // Board reveal: the teacher "writes" as the segment plays
      const startReveal = (ms: number) => {
        const step = Math.max(900, ms / Math.max(lines, 1));
        let n = 0;
        revealTimer.current = setInterval(() => {
          n += 1;
          setReveal(n);
          if (n >= lines && revealTimer.current) {
            clearInterval(revealTimer.current);
            revealTimer.current = null;
          }
        }, step);
      };

      if (segment.audio_url) {
        const a = new Audio(segment.audio_url);
        audioRef.current = a;
        a.onended = advance;
        a.onerror = () => {
          // Audio failed (old cache, offline) — fall back to the device voice
          a.onended = null;
          audioRef.current = null;
          speak();
        };
        void a.play().catch(() => speak());
        startReveal(Math.max(10000, a.duration ? a.duration * 1000 : totalMs));
        return;
      }

      const speak = () => {
        if (typeof window === "undefined" || !window.speechSynthesis) {
          // No speech available: reveal the board on a timer so the lesson still "runs"
          startReveal(totalMs);
          setTimeout(advance, totalMs);
          return;
        }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(segment.speech);
        const v = pickVoice();
        if (v) u.voice = v;
        u.lang = v?.lang || "en-NG";
        u.rate = 0.97;
        u.pitch = 1.0;
        u.onend = advance;
        u.onerror = advance;
        window.speechSynthesis.speak(u);
        startReveal(totalMs);
      };
      speak();
    },
    [advance],
  );

  const onPlayPause = () => {
    if (playing) {
      stopEverything();
      setPlaying(false);
      return;
    }
    if (done) {
      setIdx(0);
      setReveal(0);
      setDone(false);
    }
    setPlaying(true);
    playSegment(seg, boardLines.length);
  };

  const jump = (next: number) => {
    stopEverything();
    setPlaying(false);
    setDone(false);
    setReveal(0);
    setIdx(Math.min(Math.max(next, 0), segments.length - 1));
  };

  React.useEffect(() => stopEverything, [stopEverything]);

  async function ask() {
    if (!askText.trim()) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await fetch(`/api/classrooms/${classroom.slug}/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: askText.trim() }),
      });
      const d = (await res.json().catch(() => ({}))) as { id?: string; question?: string; answer?: string; displayName?: string; error?: string };
      if (!res.ok || !d.answer) {
        setAskError(d.error ?? "The teacher could not answer just now — try again.");
        return;
      }
      setQlist((q) => [
        { id: d.id!, question: d.question!, answer: d.answer!, display_name: d.displayName ?? "You", created_at: new Date().toISOString() },
        ...q,
      ]);
      setAskText("");
    } catch {
      setAskError("Network problem — try again.");
    } finally {
      setAsking(false);
    }
  }

  function readAloud(q: QItem) {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(`${q.question} ... ${q.answer ?? ""}`);
    const v = pickVoice();
    if (v) u.voice = v;
    u.lang = v?.lang || "en-NG";
    u.rate = 0.97;
    window.speechSynthesis.speak(u);
  }

  if (!seg) return null;

  return (
    <div className="space-y-6">
      {/* teacher card */}
      <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-lg font-bold text-secondary">
          {classroom.teacher_name.replace(/^Mrs?\.?\s+/i, "").slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {classroom.teacher_name} <span className="font-normal text-ink-muted">· AI teacher</span>
          </p>
          <p className="text-xs text-ink-muted">
            {classroom.accent}
            {" · "}
            {classroom.audio_mode === "recorded"
              ? "recorded voice"
              : voiceIsNG
                ? "Nigerian English voice ✓"
                : voiceName
                  ? `speaking with ${voiceName}`
                  : "uses your phone's voice — Chrome on Android has a Nigerian English voice"}
          </p>
        </div>
        <span className="flex items-center gap-1 text-xs text-ink-muted">
          <Users className="h-3.5 w-3.5" aria-hidden />
          {classroom.views.toLocaleString()} learners
        </span>
      </div>

      {/* the board */}
      <div className="overflow-hidden rounded-card border-4 border-[#5b4636] bg-[#20362a] shadow-lg">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/60">
            {done ? "Lesson complete" : `${seg.position}/${segments.length} · ${seg.heading}`}
          </p>
          <p className="text-xs text-white/50">{classroom.subject}</p>
        </div>
        <div className="min-h-[240px] px-5 py-6 sm:min-h-[280px]">
          {boardLines.map((line, i) => {
            const isHeading = line.startsWith("# ");
            const text = isHeading ? line.slice(2) : line;
            const shown = done || playing ? i < reveal || i < 1 : i < 1 && !playing;
            return (
              <p
                key={i}
                className={cn(
                  "transition-all duration-700 ease-out",
                  isHeading ? "mt-3 text-xl font-bold text-[#e8f0e5]" : "mt-1.5 text-base text-[#e8f0e5]/90",
                  shown ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
                )}
                style={{ fontFamily: "'Segoe Script', 'Bradley Hand', cursive" }}
              >
                {text}
              </p>
            );
          })}
        </div>
        {/* progress dots */}
        <div className="flex items-center gap-1.5 px-4 pb-3">
          {segments.map((s, i) => (
            <button
              key={s.position}
              type="button"
              aria-label={`Segment ${s.position}`}
              onClick={() => jump(i)}
              className={cn("h-1.5 flex-1 rounded-full", i < idx || done ? "bg-[#e8f0e5]/70" : i === idx ? "bg-accent" : "bg-white/20")}
            />
          ))}
        </div>
      </div>

      {/* controls + subtitle */}
      <div className="rounded-card border border-line bg-surface p-4">
        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => jump(idx - 1)} disabled={idx === 0} aria-label="Previous part">
            <SkipBack className="h-4 w-4" aria-hidden />
          </Button>
          <Button size="lg" onClick={onPlayPause} aria-label={playing ? "Pause the teacher" : "Play the lesson"}>
            {playing ? <Pause className="h-5 w-5" aria-hidden /> : <Play className="h-5 w-5" aria-hidden />}
            {done ? "Replay lesson" : playing ? "Pause" : idx === 0 && reveal === 0 ? "Start the class" : "Continue"}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => jump(idx + 1)} disabled={idx === segments.length - 1} aria-label="Next part">
            <SkipForward className="h-4 w-4" aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => { stopEverything(); setPlaying(false); setReveal(0); setIdx(0); setDone(false); }} aria-label="Restart lesson">
            <RotateCcw className="h-4 w-4" aria-hidden />
          </Button>
        </div>
        <div className="mt-4 max-h-44 overflow-y-auto rounded-card bg-canvas p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Now teaching</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink">{seg.speech}</p>
        </div>
      </div>

      {/* ask the teacher */}
      <div className="rounded-card border border-line bg-surface p-4">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-accent" aria-hidden />
          Ask {classroom.teacher_name}
        </h3>
        {signedIn ? (
          <>
            <div className="mt-3 flex gap-2">
              <textarea
                value={askText}
                onChange={(e) => setAskText(e.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="e.g. Is the narrator of Wounds to Wings a boy or a girl?"
                className="field flex-1 resize-none"
                aria-label="Your question for the teacher"
              />
              <Button onClick={ask} loading={asking} className="self-end" aria-label="Send question">
                <Send className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            {askError ? (
              <div className="mt-3">
                <Alert onDismiss={() => setAskError(null)}>{askError}</Alert>
              </div>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">
            <a href="/login" className="font-medium text-primary hover:underline">
              Sign in
            </a>{" "}
            to ask the teacher a question — your question and the answer help every learner in this class.
          </p>
        )}

        <div className="mt-4 space-y-3">
          {qlist.length === 0 ? (
            <p className="text-sm text-ink-faint">No questions yet — be the first to ask.</p>
          ) : (
            qlist.map((q) => (
              <div key={q.id} className="rounded-card border border-line bg-canvas p-3">
                <p className="text-sm font-medium">
                  {q.question} <span className="font-normal text-ink-faint">— {q.display_name}</span>
                </p>
                <div className="mt-2 flex items-start justify-between gap-2">
                  <p className="flex-1 text-sm leading-relaxed text-ink-muted">{q.answer}</p>
                  <button
                    type="button"
                    onClick={() => readAloud(q)}
                    className="shrink-0 rounded-full p-1.5 text-ink-muted transition-colors hover:bg-secondary-soft hover:text-secondary"
                    aria-label="Read this answer aloud"
                    title="Read aloud"
                  >
                    <Volume2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
