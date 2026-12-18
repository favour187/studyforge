"use client";

/**
 * Browser realtime client.
 *
 * Connects to the StudyForge realtime server over WebSocket with automatic
 * reconnection (exponential backoff), heartbeat and message replay-safe
 * subscription. A single shared socket serves every open room/channel.
 */
import * as React from "react";
import type { ClientMessage, ServerMessage } from "@/realtime/types";

export type RealtimeStatus = "connecting" | "open" | "offline";

type StatusListener = (s: RealtimeStatus) => void;
type MessageListener = (m: ServerMessage) => void;

let socket: WebSocket | null = null;
let status: RealtimeStatus = "connecting";
let attempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let started = false;
let lastUrl = "";

const messageListeners = new Set<MessageListener>();
const statusListeners = new Set<StatusListener>();

/**
 * Where to open the socket.
 *
 *  - Explicit override always wins (local experiments).
 *  - On the deployed site the socket is served by the same worker at `/ws`,
 *    so we must stay on this origin — `studyforge.xyz` has no port 3001.
 *  - Locally the Node `ws` server runs beside `next dev` on its own port.
 */
function wsUrl(): string {
  const configured = process.env.NEXT_PUBLIC_REALTIME_URL;
  if (configured) return configured;
  if (typeof window === "undefined") return "";
  const { protocol, hostname, port } = window.location;
  const proto = protocol === "https:" ? "wss:" : "ws:";

  const bare = port === "" || port === "443" || port === "80";
  const deployed =
    hostname === "studyforge.xyz" ||
    hostname === "www.studyforge.xyz" ||
    hostname.endsWith(".workers.dev");
  if (bare || deployed) return `${proto}//${hostname}/ws`;

  const rtPort = process.env.NEXT_PUBLIC_REALTIME_PORT || "3001";
  return `${proto}//${hostname}:${rtPort}/ws`;
}

function setStatus(next: RealtimeStatus) {
  if (status === next) return;
  status = next;
  for (const l of statusListeners) l(next);
}

function scheduleReconnect() {
  if (reconnectTimer || typeof window === "undefined") return;
  const delay = Math.min(15_000, 700 * Math.pow(1.7, attempt)) + Math.random() * 300;
  attempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect() {
  if (typeof window === "undefined") return;
  const url = wsUrl();
  if (!url) return;
  lastUrl = url;
  setStatus("connecting");

  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    scheduleReconnect();
    return;
  }
  socket = ws;

  ws.onopen = () => {
    attempt = 0;
    setStatus("open");
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ t: "ping" } satisfies ClientMessage));
        } catch {
          /* ignore */
        }
      }
    }, 25_000);
    // Re-subscribe to everything the app cares about after a reconnect
    for (const room of activeRooms) {
      try {
        ws.send(JSON.stringify({ t: "subscribe", room } satisfies ClientMessage));
      } catch {
        /* ignore */
      }
    }
  };

  ws.onmessage = (ev) => {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(ev.data as string) as ServerMessage;
    } catch {
      return;
    }
    for (const l of messageListeners) l(msg);
  };

  ws.onclose = () => {
    if (socket === ws) socket = null;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    setStatus("offline");
    scheduleReconnect();
  };

  ws.onerror = () => {
    // onclose will follow; nothing to do here
  };
}

const activeRooms = new Set<string>();

function ensureStarted() {
  if (started || typeof window === "undefined") return;
  started = true;
  connect();
  window.addEventListener("online", () => {
    if (!socket || socket.readyState > WebSocket.OPEN) {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      attempt = 0;
      connect();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && (!socket || socket.readyState > WebSocket.OPEN)) {
      attempt = 0;
      connect();
    }
  });
}

export function sendRealtime(msg: ClientMessage): boolean {
  ensureStarted();
  if (msg.t === "subscribe") activeRooms.add(msg.room);
  if (msg.t === "unsubscribe") activeRooms.delete(msg.room);
  if (socket && socket.readyState === WebSocket.OPEN) {
    try {
      socket.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function subscribeRealtime(cb: MessageListener): () => void {
  ensureStarted();
  messageListeners.add(cb);
  return () => {
    messageListeners.delete(cb);
  };
}

export function getRealtimeStatus(): RealtimeStatus {
  return status;
}

export function useRealtimeStatus(): RealtimeStatus {
  const [s, setS] = React.useState<RealtimeStatus>(status);
  React.useEffect(() => {
    ensureStarted();
    const l: StatusListener = (next) => setS(next);
    statusListeners.add(l);
    setS(status);
    return () => {
      statusListeners.delete(l);
    };
  }, []);
  return s;
}

/** Subscribe to a specific message type while the component is mounted. */
export function useRealtimeMessage<T extends ServerMessage["t"]>(
  type: T,
  handler: (msg: Extract<ServerMessage, { t: T }>) => void,
) {
  const ref = React.useRef(handler);
  React.useEffect(() => {
    ref.current = handler;
  });
  React.useEffect(() => {
    const off = subscribeRealtime((msg) => {
      if (msg.t === type) ref.current(msg as Extract<ServerMessage, { t: T }>);
    });
    return off;
  }, [type]);
}
