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
};
