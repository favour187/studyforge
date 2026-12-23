"use client";

/**
 * Collaborative whiteboard.
 *
 * - Normalised coordinates (0..1) so boards look identical on any screen.
 * - Every action becomes an operation sent over the realtime channel, persisted
 *   with a monotonic sequence number and replayed for late joiners.
 * - Tools: pen, highlighter, eraser, line, arrow, rectangle, ellipse, text
 *   (with a maths symbol palette), image-by-URL, undo, clear.
 */
import * as React from "react";
import { cn } from "@/lib/utils";
import { sendRealtime } from "@/lib/realtime-client";
import { erasureTargets } from "@/lib/wb-hittest";
import type { PersistedWbOp, WbOp, WriteAccess } from "@/realtime/types";
import {
  Pen,
  Highlighter,
  Eraser,
  Minus,
  MoveUpRight,
  Square,
  Circle,
  Type,
  Image as ImageIcon,
  Undo2,
  Trash2,
  Send,
  Sparkles,
  PenTool,
} from "lucide-react";

type Tool =
  | "pen"
  | "highlighter"
  | "eraser"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "text"
  | "image";

const COLORS = ["#0F172A", "#4338CA", "#7C3AED", "#06B6D4", "#DC2626", "#059669", "#D97706"];
const WIDTHS = [2, 4, 7, 12];
const MATH_SYMBOLS = ["²", "³", "√", "π", "θ", "∞", "±", "≤", "≥", "≠", "×", "÷", "Δ", "α", "β", "∫", "₁", "₂", "→", "°"];

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 12)
    : Math.random().toString(36).slice(2, 14);

export function Whiteboard({
  roomId,
  initialOps,
  writeAccess = "granted",
  onAskWrite,
  compact = false,
}: {
  roomId: string;
  initialOps: PersistedWbOp[];
  /** My current drawing permission — see `WriteAccess` in realtime/types. */
  writeAccess?: WriteAccess;
  /** Ask the host for permission (shown when access is not yet granted). */
  onAskWrite?: () => void;
  compact?: boolean;
}) {
  const canEdit = writeAccess === "granted";
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [tool, setTool] = React.useState<Tool>("pen");
  const [color, setColor] = React.useState(COLORS[1]);
  const [width, setWidth] = React.useState(WIDTHS[1]);
  const [textDraft, setTextDraft] = React.useState("");
  const [textSize, setTextSize] = React.useState(18);
  const textAreaRef = React.useRef<HTMLTextAreaElement>(null);
  const [pendingText, setPendingText] = React.useState<{ x: number; y: number } | null>(null);
  const [pendingImage, setPendingImage] = React.useState<{ x: number; y: number } | null>(null);
  const [imageUrl, setImageUrl] = React.useState("");
  const [showMath, setShowMath] = React.useState(false);
  const [drawing, setDrawing] = React.useState(false);
  const [ops, setOps] = React.useState<PersistedWbOp[]>(() => [...initialOps]);
  const [activeStroke, setActiveStroke] = React.useState<WbOp | null>(null);
  const lastLocalSeq = React.useRef(0);
  const imageCache = React.useRef(new Map<string, HTMLImageElement>());
  // `renderOp` lives inside `draw`, and async image loads need to re-enter it.
  // A ref avoids the self-reference-before-declaration trap.
  const drawRef = React.useRef<() => void>(() => {});

  React.useEffect(() => {
    setOps([...initialOps]);
  }, [initialOps]);

  const visibleOps = React.useMemo(() => {
    // Two passes, deliberately: a `delete` arrives AFTER the element it
    // removes, so a single forward walk would check `deleted` before the
    // delete has been seen and resurrect erased strokes on every replay.
    const deleted = new Set<string>();
    let lastClearSeq = Number.NEGATIVE_INFINITY;
    for (const op of ops) {
      if (op.type === "delete" && op.targetId) deleted.add(op.targetId);
      if (op.type === "clear") lastClearSeq = Math.max(lastClearSeq, op.seq ?? Number.NEGATIVE_INFINITY);
    }
    return ops.filter((op) => {
      if (op.type === "delete" || op.type === "clear") return false;
      const seq = op.seq ?? Number.NEGATIVE_INFINITY;
      // Fresh optimistic ops (no server seq yet) are newer than any clear.
      if (Number.isFinite(seq) && seq < lastClearSeq) return false;
      return !deleted.has(op.id);
    });
  }, [ops]);

  /* ------------------------------------------------------------- eraser */

  const ERASER_R = 18;
  const eraserPosRef = React.useRef<{ x: number; y: number } | null>(null);
  const erasedThisDrag = React.useRef(new Set<string>());

  /* ------------------------------------------------------------- rendering */

  const draw = React.useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // subtle grid
    ctx.save();
    ctx.strokeStyle = "rgba(148,163,184,0.18)";
    ctx.lineWidth = 1;
    const step = 28;
    for (let x = step; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }
    ctx.restore();

    const px = (nx: number) => nx * w;
    const py = (ny: number) => ny * h;

    const renderOp = (op: WbOp, alpha = 1) => {
      ctx.save();
      ctx.globalAlpha = op.type === "stroke" && op.tool === "highlighter" ? 0.35 * alpha : alpha;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (op.type === "stroke") {
        ctx.strokeStyle = op.color;
        // width is authored in "1000px units" then scaled for consistency
        ctx.lineWidth = op.width;
        ctx.beginPath();
        const p = op.points;
        if (p.length >= 4) {
          ctx.moveTo(px(p[0]), py(p[1]));
          for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(px(p[i]), py(p[i + 1]));
          ctx.stroke();
        } else if (p.length === 2) {
          ctx.arc(px(p[0]), py(p[1]), Math.max(1, op.width / 2), 0, Math.PI * 2);
          ctx.fillStyle = op.color;
          ctx.fill();
        }
      } else if (op.type === "shape") {
        ctx.strokeStyle = op.color;
        ctx.lineWidth = op.width;
        const x = Math.min(px(op.x1), px(op.x2));
        const y = Math.min(py(op.y1), py(op.y2));
        const rw = Math.abs(px(op.x2) - px(op.x1));
        const rh = Math.abs(py(op.y2) - py(op.y1));
        if (op.shape === "rect") {
          ctx.strokeRect(x, y, rw, rh);
        } else if (op.shape === "ellipse") {
          ctx.beginPath();
          ctx.ellipse(x + rw / 2, y + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (op.shape === "line" || op.shape === "arrow") {
          ctx.beginPath();
          ctx.moveTo(px(op.x1), py(op.y1));
          ctx.lineTo(px(op.x2), py(op.y2));
          ctx.stroke();
          if (op.shape === "arrow") {
            const angle = Math.atan2(py(op.y2) - py(op.y1), px(op.x2) - px(op.x1));
            const head = 12;
            ctx.beginPath();
            ctx.moveTo(px(op.x2), py(op.y2));
            ctx.lineTo(px(op.x2) - head * Math.cos(angle - Math.PI / 7), py(op.y2) - head * Math.sin(angle - Math.PI / 7));
            ctx.moveTo(px(op.x2), py(op.y2));
            ctx.lineTo(px(op.x2) - head * Math.cos(angle + Math.PI / 7), py(op.y2) - head * Math.sin(angle + Math.PI / 7));
            ctx.stroke();
          }
        }
      } else if (op.type === "text") {
        ctx.fillStyle = op.color;
        // Text is authored against a ~720px-wide board: scale with the real
        // board so it stays proportionate on phones and large screens.
        let fs = Math.max(10, Math.round(op.fontSize * (w / 720)));
        ctx.font = `500 ${fs}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textBaseline = "top";
        let lines = wrapText(ctx, op.text, Math.max(60, op.w * w));
        // One text op must never eat the board: shrink until it fits ~40%
        // of the board height.
        while (lines.length * (fs + 4) > 0.4 * h && fs > 10) {
          fs = Math.max(10, Math.round(fs * 0.85));
          ctx.font = `500 ${fs}px ui-sans-serif, system-ui, sans-serif`;
          lines = wrapText(ctx, op.text, Math.max(60, op.w * w));
        }
        lines.forEach((line, i) => {
          ctx.fillText(line, px(op.x), py(op.y) + i * (fs + 4));
        });
      } else if (op.type === "image") {
        let img = imageCache.current.get(op.url);
        if (!img) {
          img = new Image();
          img.crossOrigin = "anonymous";
          img.src = op.url;
          img.onload = () => requestAnimationFrame(() => drawRef.current());
          imageCache.current.set(op.url, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          try {
            ctx.drawImage(img, px(op.x), py(op.y), op.w * w, op.h * h);
          } catch {
            /* tainted canvas — skip */
          }
        } else {
          ctx.fillStyle = "rgba(148,163,184,0.2)";
          ctx.fillRect(px(op.x), py(op.y), op.w * w, op.h * h);
        }
      }
      ctx.restore();
    };

    for (const op of visibleOps) renderOp(op);
    if (activeStroke) renderOp(activeStroke, 0.9);

    // eraser: show exactly what the eraser circle will remove
    if (tool === "eraser" && eraserPosRef.current) {
      const p = eraserPosRef.current;
      ctx.save();
      ctx.beginPath();
      ctx.arc(px(p.x), py(p.y), ERASER_R, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(15,23,42,0.06)";
      ctx.fill();
      ctx.strokeStyle = "rgba(71,85,105,0.85)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }, [visibleOps, activeStroke, tool]);

  React.useEffect(() => {
    drawRef.current = draw;
  });

  React.useEffect(() => {
    const raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [draw]);

  React.useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [draw]);

  /* ------------------------------------------------------------ operations */

  const emit = React.useCallback(
    (op: WbOp) => {
      const ok = sendRealtime({ t: "wb_op", room: roomId, op });
      if (ok) {
        lastLocalSeq.current += 1;
        // optimistic apply — server echo will replace it with the persisted seq
        setOps((prev) => [...prev, { ...op, seq: Number.NEGATIVE_INFINITY + lastLocalSeq.current, at: new Date().toISOString() }]);
      }
      return ok;
    },
    [roomId],
  );

  function pointerPos(e: React.PointerEvent): { x: number; y: number } {
    const rect = wrapRef.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }

  const draftRef = React.useRef<{ startX: number; startY: number; points: number[] } | null>(null);

  function eraseAt(x: number, y: number) {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const targets = erasureTargets(visibleOps, x, y, Math.max(1, rect.width), Math.max(1, rect.height), ERASER_R);
    for (const id of targets) {
      if (erasedThisDrag.current.has(id)) continue;
      erasedThisDrag.current.add(id);
      emit({ id: uid(), type: "delete", targetId: id, author: "" });
    }
  }

  function trackEraserCursor(e: React.PointerEvent) {
    // imperative canvas cursor — only ever called from pointer handlers
    // eslint-disable-next-line react-hooks/immutability
    eraserPosRef.current = pointerPos(e);
    requestAnimationFrame(() => drawRef.current());
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!canEdit || e.button !== 0) return;
    // Only a click on the canvas itself starts a mark. Clicks on overlays
    // (maths palette, the text editor, the permission banner) bubble up to
    // this handler and used to MOVE an open text box to the button's
    // position — the "my text box jumps when I tap a symbol" bug.
    if (e.target !== canvasRef.current) return;
    const { x, y } = pointerPos(e);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

    if (tool === "text") {
      // Tapping elsewhere moves the box (a student mid-working keeps their
      // text); the draft survives instead of being silently discarded.
      setPendingText((prev) => (prev ? { ...prev, x, y } : { x, y }));
      requestAnimationFrame(() => textAreaRef.current?.focus());
      return;
    }
    if (tool === "image") {
      setPendingImage({ x, y });
      setImageUrl("");
      return;
    }

    setDrawing(true);
    if (tool === "eraser") {
      // a tap erases, not just a drag
      erasedThisDrag.current.clear();
      eraseAt(x, y);
      eraserPosRef.current = { x, y };
      return;
    }
    if (tool === "pen" || tool === "highlighter") {
      draftRef.current = { startX: x, startY: y, points: [x, y] };
      setActiveStroke({
        id: uid(),
        type: "stroke",
        tool: tool === "highlighter" ? "highlighter" : "pen",
        color,
        width: tool === "highlighter" ? width * 2 : width,
        points: [x, y],
        author: "",
      });
    } else {
      draftRef.current = { startX: x, startY: y, points: [x, y] };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (tool === "eraser") trackEraserCursor(e);
    if (!drawing) return;
    const { x, y } = pointerPos(e);

    if (tool === "eraser") {
      eraseAt(x, y);
      return;
    }
    const d = draftRef.current;
    if (!d) return;

    if (tool === "pen" || tool === "highlighter") {
      d.points.push(x, y);
      setActiveStroke((prev) =>
        prev && prev.type === "stroke" ? { ...prev, points: [...d.points] } : prev,
      );
    } else {
      // shape preview handled by activeStroke-like draft
      setActiveStroke({
        id: "draft",
        type: "shape",
        shape: tool === "line" ? "line" : tool === "arrow" ? "arrow" : tool === "rect" ? "rect" : "ellipse",
        color,
        width,
        x1: d.startX,
        y1: d.startY,
        x2: x,
        y2: y,
        author: "",
      } as WbOp);
    }
  }

  function onPointerUp() {
    if (!drawing) return;
    setDrawing(false);
    const d = draftRef.current;
    draftRef.current = null;
    if (!d) {
      setActiveStroke(null);
      return;
    }

    if (tool === "pen" || tool === "highlighter") {
      if (d.points.length >= 4) {
        emit({
          id: uid(),
          type: "stroke",
          tool: tool === "highlighter" ? "highlighter" : "pen",
          color,
          width: tool === "highlighter" ? width * 2 : width,
          points: d.points.map((n) => Math.round(n * 10000) / 10000),
          author: "",
        });
      }
    } else if (tool === "line" || tool === "arrow" || tool === "rect" || tool === "ellipse") {
      const moved = Math.hypot(d.points[d.points.length - 2] - d.startX, d.points[d.points.length - 1] - d.startY);
      if (moved > 0.01) {
        emit({
          id: uid(),
          type: "shape",
          shape: tool,
          color,
          width,
          x1: d.startX,
          y1: d.startY,
          x2: d.points[d.points.length - 2],
          y2: d.points[d.points.length - 1],
          author: "",
        });
      }
    }
    setActiveStroke(null);
  }

  function commitText() {
    if (!pendingText) return;
    const text = textDraft.trim();
    if (text) {
      emit({
        id: uid(),
        type: "text",
        x: pendingText.x,
        y: pendingText.y,
        w: 0.4,
        text,
        color,
        fontSize: textSize,
        author: "",
      });
    }
    setPendingText(null);
    setTextDraft("");
  }

  function commitImage() {
    if (!pendingImage) return;
    const url = imageUrl.trim();
    if (/^https?:\/\//i.test(url)) {
      emit({
        id: uid(),
        type: "image",
        x: pendingImage.x,
        y: pendingImage.y,
        w: 0.32,
        h: 0.32,
        url,
        author: "",
      });
    }
    setPendingImage(null);
    setImageUrl("");
  }

  function undo() {
    // Remove the most recent op authored by me
    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i];
      if (op.type === "delete" || op.type === "clear") continue;
      emit({ id: uid(), type: "delete", targetId: op.id, author: "" });
      return;
    }
  }

  function clearAll() {
    if (!window.confirm("Clear the whole board for everyone in this room?")) return;
    emit({ id: uid(), type: "clear", author: "" });
  }

  /* ------------------------------------------------------------------ UI */

  const tools: { id: Tool; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "pen", label: "Draw", icon: Pen },
    { id: "text", label: "Type", icon: Type },
    { id: "highlighter", label: "Highlight", icon: Highlighter },
    { id: "eraser", label: "Erase", icon: Eraser },
    { id: "line", label: "Line", icon: Minus },
    { id: "arrow", label: "Arrow", icon: MoveUpRight },
    { id: "rect", label: "Box", icon: Square },
    { id: "ellipse", label: "Circle", icon: Circle },
    { id: "image", label: "Image", icon: ImageIcon },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/*
        Row 1 — the tools. Wrapping (not scrolling) so every tool is always
        reachable: nothing hides off the edge of a phone. Labels show from
        sm up, where there is room; buttons are 44px tall, comfortably
        tappable, with the active tool filled.
      */}
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-surface px-2 py-1.5">
        {tools.map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTool(t.id);
                setPendingText(null);
                setPendingImage(null);
              }}
              aria-pressed={active}
              title={t.label}
              aria-label={t.label}
              className={cn(
                "flex h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 transition-all active:scale-95",
                active
                  ? "bg-primary text-white shadow-card"
                  : "text-ink-muted hover:bg-canvas hover:text-ink",
              )}
            >
              <Icon className="h-[18px] w-[18px]" />
              <span className={cn("text-[0.5625rem] font-medium leading-none", active && "text-white")}>
                {t.label}
              </span>
            </button>
          );
        })}
      </div>

      {/*
        Row 2 — colours and stroke widths on the left, the actions people
        reach for most (Maths, Undo, Clear) pinned right. Wraps on narrow
        screens rather than hiding anything.
      */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-line bg-surface px-2 py-1.5">
        <div className="flex items-center gap-1.5">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Colour ${c}`}
              aria-pressed={color === c}
              className={cn(
                "h-7 w-7 shrink-0 rounded-full border-2 transition-transform active:scale-90",
                color === c ? "scale-110 border-ink" : "border-transparent",
              )}
              style={{ background: c }}
            />
          ))}

          <span className="mx-0.5 h-5 w-px bg-line" aria-hidden />

          {WIDTHS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWidth(w)}
              aria-label={`Stroke width ${w}`}
              aria-pressed={width === w}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                width === w ? "bg-primary-soft ring-1 ring-primary/40" : "hover:bg-canvas",
              )}
            >
              <span
                className="rounded-full bg-ink"
                style={{ width: Math.min(16, w + 2), height: Math.min(16, w + 2) }}
              />
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowMath((v) => !v)}
            aria-pressed={showMath}
            title="Maths symbols"
            className={cn(
              "flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors",
              showMath ? "bg-secondary-soft text-secondary" : "text-ink-muted hover:bg-canvas hover:text-ink",
            )}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Maths</span>
          </button>
          <button
            type="button"
            onClick={undo}
            disabled={!canEdit}
            title="Undo my last mark"
            aria-label="Undo my last mark"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink disabled:opacity-40"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={clearAll}
            disabled={!canEdit}
            title="Clear board"
            aria-label="Clear board"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>



      {/* canvas */}
      <div
        ref={wrapRef}
        className={cn(
          "relative min-h-[320px] flex-1 touch-none select-none bg-white",
          tool === "text" ? "cursor-text" : tool === "eraser" ? "cursor-none" : "cursor-crosshair",
        )}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          if (drawing) onPointerUp();
          if (eraserPosRef.current) {
            eraserPosRef.current = null;
            requestAnimationFrame(() => drawRef.current());
          }
        }}
      >
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

        {/* Maths palette overlays the board instead of pushing it down —
            opening it must never shift the canvas or move an open text box. */}
        {showMath && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-30 flex justify-center px-3">
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-control border border-line bg-white/95 p-1.5 shadow-pop backdrop-blur">
              {MATH_SYMBOLS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setTool("text");
                    // Keep an open text box exactly where the student put it —
                    // only open a new one at the centre if none is open.
                    setPendingText((prev) => prev ?? { x: 0.4, y: 0.4 });
                    setTextDraft((t) => t + s);
                    requestAnimationFrame(() => textAreaRef.current?.focus());
                  }}
                  className="h-8 min-w-8 rounded-lg border border-secondary/25 bg-surface px-1.5 text-base hover:border-secondary active:scale-95"
                >
                  {s}
                </button>
              ))}
              <span className="ml-1 hidden self-center text-[0.6875rem] text-secondary sm:inline">
                Insert into a text box
              </span>
            </div>
          </div>
        )}

        {writeAccess !== "granted" && (
          <div className="absolute inset-x-0 top-3 z-10 mx-auto w-[min(22rem,calc(100%-1.5rem))] rounded-card border border-line bg-white/95 p-3 text-center shadow-pop backdrop-blur">
            {writeAccess === "requested" ? (
              <>
                <p className="text-sm font-medium">Waiting for the host…</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  You asked to draw. The host has to allow it first.
                </p>
                <div className="mt-2.5 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={onAskWrite}
                    className="btn btn-secondary btn-sm"
                    disabled
                  >
                    Request sent
                  </button>
                </div>
              </>
            ) : writeAccess === "denied" ? (
              <>
                <p className="text-sm font-medium">The host declined your request</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  You can still read the board and chat. Ask again if you change your mind.
                </p>
                <div className="mt-2.5 flex justify-center">
                  <button type="button" onClick={onAskWrite} className="btn btn-primary btn-sm">
                    Ask again
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-medium">Viewing only</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Ask the host for permission and you can draw on this board too.
                </p>
                <div className="mt-2.5 flex justify-center">
                  <button type="button" onClick={onAskWrite} className="btn btn-primary btn-sm">
                    <PenTool className="h-3.5 w-3.5" aria-hidden />
                    Ask to draw
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {visibleOps.length === 0 && !drawing && canEdit && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-card border border-dashed border-line-strong bg-white/80 px-5 py-3 text-center text-sm text-ink-muted">
              Draw it, or hit Type and write it — everyone sees it live.
            </p>
          </div>
        )}

        {/* text placement */}
        {pendingText && (
          <div
            className="absolute z-10 w-72 rounded-control border border-primary bg-white p-2 shadow-pop"
            style={{
              left: `${Math.min(70, pendingText.x * 100)}%`,
              top: `${Math.min(75, pendingText.y * 100)}%`,
            }}
          >
            <textarea
              autoFocus
              ref={textAreaRef}
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitText();
                }
                if (e.key === "Escape") setPendingText(null);
              }}
              rows={3}
              maxLength={600}
              placeholder="Type text, maths or a working… (Enter to place)"
              className="field resize-none text-sm"
            />
            <div className="mt-1.5 flex items-center gap-1">
              <span className="mr-0.5 text-[0.6875rem] text-ink-muted">Size</span>
              {[
                { s: 14, l: "S" },
                { s: 18, l: "M" },
                { s: 26, l: "L" },
                { s: 36, l: "XL" },
              ].map((o) => (
                <button
                  key={o.s}
                  type="button"
                  onClick={() => setTextSize(o.s)}
                  aria-pressed={textSize === o.s}
                  aria-label={`Text size ${o.l}`}
                  className={cn(
                    "h-7 min-w-7 rounded-lg border text-xs font-semibold transition-colors",
                    textSize === o.s
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-line text-ink-muted hover:bg-canvas",
                  )}
                >
                  {o.l}
                </button>
              ))}
            </div>
            <div className="mt-1.5 flex justify-end gap-1.5">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPendingText(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={commitText}>
                <Send className="h-3.5 w-3.5" aria-hidden />
                Place
              </button>
            </div>
          </div>
        )}

        {/* image placement */}
        {pendingImage && (
          <div
            className="absolute z-10 w-72 rounded-control border border-primary bg-white p-2 shadow-pop"
            style={{
              left: `${Math.min(65, pendingImage.x * 100)}%`,
              top: `${Math.min(70, pendingImage.y * 100)}%`,
            }}
          >
            <label className="label" htmlFor="wb-img-url">
              Image URL (paste a link)
            </label>
            <input
              id="wb-img-url"
              autoFocus
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitImage();
                if (e.key === "Escape") setPendingImage(null);
              }}
              placeholder="https://…"
              className="field text-sm"
            />
            <div className="mt-1.5 flex justify-end gap-1.5">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPendingImage(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={commitImage}
                disabled={!/^https?:\/\//i.test(imageUrl.trim())}
              >
                Add image
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line bg-surface px-3 py-1.5 text-[0.6875rem] text-ink-muted">
        <span>
          {tools.find((t) => t.id === tool)?.label} · {visibleOps.length} element
          {visibleOps.length === 1 ? "" : "s"}
        </span>
        <span className="hidden sm:inline">Everything saves automatically to this room</span>
      </div>
    </div>
  );
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(" ");
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    out.push(line);
  }
  return out;
}
