/**
 * Realtime protocol — shared by the Node WebSocket server, the browser client
 * and (future) a Cloudflare Durable Object implementation.
 * Platform-agnostic: no Node or DOM APIs here.
 */

/**
 * Who may draw on the whiteboard.
 *   none      joined a public room, has not asked the host yet
 *   requested asked the host, waiting for an answer
 *   granted   may draw
 *   denied    host said no (may ask again)
 * Owners and moderators are always treated as `granted`.
 */
export type WriteAccess = "none" | "requested" | "granted" | "denied";

export type Participant = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: "owner" | "moderator" | "participant";
  writeAccess: WriteAccess;
  online: boolean;
  lastSeenAt?: number;
};

export type RoomMessage = {
  id: string;
  roomId: string;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  kind: "text" | "question_share" | "system" | "answer" | "file";
  body: string;
  payload: Record<string, unknown>;
  createdAt: string;
  tempId?: string;
};

/** Whiteboard operations — append-only, replayed in seq order. */
export type WbOp =
  | {
      id: string;
      type: "stroke";
      tool: "pen" | "highlighter";
      color: string;
      width: number;
      points: number[]; // flat [x0,y0,x1,y1,…] in normalized 0..1 space
      author: string;
    }
  | {
      id: string;
      type: "shape";
      shape: "rect" | "ellipse" | "line" | "arrow";
      color: string;
      width: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      author: string;
    }
  | {
      id: string;
      type: "text";
      x: number;
      y: number;
      w: number;
      text: string;
      color: string;
      fontSize: number;
      author: string;
    }
  | { id: string; type: "image"; x: number; y: number; w: number; h: number; url: string; author: string }
  | { id: string; type: "delete"; targetId: string; author: string }
  | { id: string; type: "clear"; author: string };

export type PersistedWbOp = WbOp & { seq: number; at: string };

export type RoomState = {
  roomId: string;
  name: string;
  participants: Participant[];
  messages: RoomMessage[];
  whiteboard: PersistedWbOp[];
  focusedQuestionId: string | null;
  focusedQuestion?: {
    id: string;
    stem: string;
    subjectName: string;
    options: { id: string; label: string; text: string }[];
  } | null;
};

/* --------------------------------------------------------------- client → server */

export type ClientMessage =
  | { t: "subscribe"; room: string }
  | { t: "unsubscribe"; room: string }
  | { t: "chat"; room: string; body: string; kind?: "text" | "answer" | "question_share"; payload?: Record<string, unknown>; tempId?: string }
  | { t: "typing"; room: string }
  | { t: "wb_op"; room: string; op: WbOp }
  | { t: "focus"; room: string; questionId: string | null }
  /** Ask the host for permission to draw (public rooms). */
  | { t: "ask_write"; room: string }
  /** Host only — grant or refuse someone's drawing permission. */
  | { t: "set_write"; room: string; userId: string; access: "granted" | "denied" }
  /** WebRTC voice signaling — relayed verbatim to `to` only. */
  | { t: "rtc"; room: string; to: string; data: { sdp?: unknown; ice?: unknown } }
  | { t: "ping" };

/* --------------------------------------------------------------- server → client */

export type ServerMessage =
  | { t: "ready"; userId: string; displayName: string }
  | { t: "subscribed"; state: RoomState }
  | { t: "chat"; room: string; message: RoomMessage }
  | { t: "typing"; room: string; userId: string; displayName: string }
  | { t: "presence"; room: string; participants: Participant[] }
  | { t: "wb_op"; room: string; op: PersistedWbOp }
  | { t: "wb_clear"; room: string; seq: number }
  | { t: "focus"; room: string; questionId: string | null; question?: RoomState["focusedQuestion"] }
  /** Someone's drawing permission changed — refresh the People panel. */
  | { t: "write_access"; room: string; userId: string; access: WriteAccess; by: string }
  | { t: "error"; code: string; message: string }
  | { t: "rtc"; room: string; from: string; fromName?: string; data: unknown }
  /** The AI teacher is speaking a lesson segment (live AI classes). */
  | { t: "teacher_segment"; room: string; classId: string; teacherName: string; position: number; heading: string; speech: string; durationMs: number }
  | { t: "class_started"; room: string; classId: string; teacherName: string; subjectName: string; topic: string }
  | { t: "class_ended"; room: string; classId: string }
  | { t: "pong" };

export function isClientMessage(v: unknown): v is ClientMessage {
  if (!v || typeof v !== "object") return false;
  const t = (v as { t?: unknown }).t;
  return (
    t === "subscribe" ||
    t === "unsubscribe" ||
    t === "chat" ||
    t === "typing" ||
    t === "wb_op" ||
    t === "focus" ||
    t === "ask_write" ||
    t === "set_write" ||
    t === "rtc" ||
    t === "ping"
  );
}
