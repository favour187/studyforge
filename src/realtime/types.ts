/**
 * Realtime protocol — shared by the Node WebSocket server, the browser client
 * and (future) a Cloudflare Durable Object implementation.
 * Platform-agnostic: no Node or DOM APIs here.
 */

export type Participant = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: "owner" | "moderator" | "participant";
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
  | { t: "error"; code: string; message: string }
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
    t === "ping"
  );
}
