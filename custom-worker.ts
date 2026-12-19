/**
 * OpenNext Worker entrypoint with a WebSocket side-door.
 *
 * `opennextjs-cloudflare build` emits `.open-next/worker.js`, which serves the
 * whole Next.js app but knows nothing about WebSockets. This file wraps it so
 * `/ws` can be handed to the `Realtime` Durable Object while every other path
 * behaves exactly as before — which keeps the single-command
 * `opennextjs-cloudflare deploy` path intact.
 */
import worker from "./.open-next/worker.js";
import { Realtime } from "./src/realtime/do";
import { bindRuntimeEnv } from "./src/lib/db";

export { Realtime };

interface DoNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

interface WorkerEnv {
  REALTIME?: DoNamespace;
  [key: string]: unknown;
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx: unknown): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      const ns = env.REALTIME;
      if (!ns) return Promise.resolve(new Response("Realtime unavailable", { status: 503 }));
      const stub = ns.get(ns.idFromName("global"));
      return stub.fetch(request);
    }
    const handler = worker as unknown as {
      fetch(req: Request, e: WorkerEnv, c: unknown): Promise<Response>;
    };
    return handler.fetch(request, env, ctx);
  },

  /**
   * Daily at 00:13 UTC — just after the D1 free-tier quota resets. Pours the
   * Neon failover buffer (rows written during yesterday's quota outage, if
   * any) back into D1. A no-op when there is nothing buffered; the lazy
   * trigger in db.ts covers the same job if traffic returns first.
   */
  async scheduled(event: { cron?: string }, env: WorkerEnv, ctx: unknown): Promise<void> {
    bindRuntimeEnv(env);
    const { runSyncback } = await import("./src/lib/syncback");
    const task = runSyncback(`cron:${event.cron ?? "unknown"}`).catch((err) => {
      console.error("[syncback] cron failed:", err);
    });
    const waitUntil = (ctx as { waitUntil?: (p: Promise<unknown>) => void } | null)?.waitUntil;
    if (waitUntil) waitUntil(task);
    else await task;
  },
};
