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
   * Hourly at :13 — soon after any D1 free-tier quota reset. Pours the Neon
   * failover buffer (rows written during a quota outage, if any) back into
   * D1, then runs the AI class follow-ups. A no-op when there is nothing
   * buffered; the lazy trigger in db.ts covers the same job if traffic
   * returns first.
   */
  async scheduled(event: { cron?: string }, env: WorkerEnv, ctx: unknown): Promise<void> {
    bindRuntimeEnv(env);
    const work = async () => {
      // 1. Pour the failover buffer back into D1 (a no-op when empty).
      let quiet = true;
      try {
        const { runSyncback } = await import("./src/lib/syncback");
        const report = await runSyncback(`cron:${event.cron ?? "unknown"}`);
        quiet = Object.keys(report.synced).length === 0 && report.errors.length === 0;
      } catch (err) {
        console.error("[syncback] cron failed:", err);
      }
      // 2. AI class follow-ups — teachers who forget, classes that stall.
      //    Only on quiet runs: a big drain needs the subrequest budget.
      if (quiet) {
        try {
          const { runRoomFollowUps } = await import("./src/lib/room-ai");
          await runRoomFollowUps();
        } catch (err) {
          console.error("[room-ai] cron failed:", err);
        }
        // 3. Study digest (in-app + email) during its 15-16h UTC window.
        try {
          const { runStudyDigest } = await import("./src/lib/email-notifications");
          await runStudyDigest();
        } catch (err) {
          console.error("[digest] cron failed:", err);
        }
        // 4. Live AI classes — schedule, notify, and start them on time.
        try {
          const { runClassScheduler } = await import("./src/lib/class-scheduler");
          const report = await runClassScheduler();
          if (report.ensured || report.notified || report.started) {
            console.log(
              `[classes] ensured ${report.ensured}, notified ${report.notified}, started ${report.started}` +
                (report.errors.length ? ` (errors: ${report.errors.join("; ")})` : ""),
            );
          }
        } catch (err) {
          console.error("[classes] cron failed:", err);
        }
      }
    };
    const waitUntil = (ctx as { waitUntil?: (p: Promise<unknown>) => void } | null)?.waitUntil;
    if (waitUntil) waitUntil(work());
    else await work();
  },
};
