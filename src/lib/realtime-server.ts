/**
 * Server → room broadcast.
 *
 * Chat messages normally originate from a WebSocket connection inside the
 * Realtime Durable Object. Server-side features (the AI class assistant)
 * also need to push a message into a live room: this hands the message to
 * the DO through its internal HTTP endpoint, which the worker's /ws router
 * never exposes to the internet.
 */
import { getBoundEnv } from "./db";

interface DoNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

function nsFromEnv(
  env: Record<string, unknown> | null | undefined,
): { ns: DoNamespace | undefined; token: string } {
  const ns = (env as { REALTIME?: DoNamespace } | null)?.REALTIME;
  const raw = (env as { SF_INTERNAL_TOKEN?: unknown } | null)?.SF_INTERNAL_TOKEN;
  const token = typeof raw === "string" ? raw.trim() : "";
  return { ns, token };
}

async function realtimeEnv(): Promise<{ ns: DoNamespace | undefined; token: string }> {
  // Bound env covers the scheduled handler and the DO itself (no request
  // scope); getCloudflareContext covers API routes.
  const bound = getBoundEnv();
  if (bound?.REALTIME) return nsFromEnv(bound);
  try {
    const mod = (await import("@opennextjs/cloudflare")) as unknown as {
      getCloudflareContext?: () => { env?: Record<string, unknown> } | undefined;
    };
    return nsFromEnv(mod.getCloudflareContext?.()?.env);
  } catch {
    return { ns: undefined, token: "" };
  }
}

export async function broadcastRoomMessage(roomId: string, message: unknown): Promise<boolean> {
  const { ns, token } = await realtimeEnv();
  if (!ns || !token) return false; // local dev / missing wiring — reload still shows the row
  try {
    const stub = ns.get(ns.idFromName("global"));
    const res = await stub.fetch(
      new Request("https://realtime/internal/broadcast", {
        method: "POST",
        headers: { "content-type": "application/json", "x-sf-internal": token },
        body: JSON.stringify({ room: roomId, message }),
      }),
    );
    return res.ok;
  } catch {
    return false; // best effort — nobody online means nobody to notify
  }
}
