/*
 * StudyForge service worker — phone-first performance.
 *
 * The app's JavaScript is standard Next.js weight (~600KB), which on a slow
 * Nigerian phone network means a dead-feeling page for several seconds on
 * every cold load. Content-hashed /_next/static assets are immutable, so
 * caching them locally is permanently safe: after one visit, every repeat
 * visit loads them instantly and works offline.
 *
 * Policy:
 *   - /_next/static, /uploads, fonts/images: cache-first (immutable).
 *   - HTML navigations: network-first, NEVER cached (auth pages are
 *     user-specific; caching private HTML between users is a leak).
 *   - /api and /ws: untouched (realtime + authed data must be live).
 */
const VERSION = "v3";
const CACHE = `sf-static-${VERSION}`;
const MAX_ENTRIES = 120;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

const IMMUTABLE = /(^\/_next\/static\/)|(^\/uploads\/)|\.(woff2?|png|jpe?g|svg|webp|gif|ico|webmanifest)$/i;

const OFFLINE_HTML = `<!doctype html><html lang="en-NG"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>You're offline · StudyForge</title>
<style>body{font-family:system-ui,sans-serif;background:#F8FAFC;color:#0F172A;display:grid;place-items:center;min-height:100vh;margin:0}
.card{max-width:420px;padding:32px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#64748B;font-size:14px;line-height:1.6}
a{display:inline-block;margin-top:16px;background:#4338CA;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600}</style></head>
<body><div class="card"><h1>You're offline</h1><p>Check your network connection and try again. Your boards and messages are saved — nothing is lost.</p>
<a href="/">Try again</a></div></body></html>`;

async function trim(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_ENTRIES) {
      await Promise.all(keys.slice(0, keys.length - MAX_ENTRIES).map((k) => cache.delete(k)));
    }
  } catch {
    /* best effort */
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/ws") return;

  if (IMMUTABLE.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.ok) {
            const cache = await caches.open(CACHE);
            await cache.put(req, res.clone());
            void trim(cache);
          }
          return res;
        } catch {
          return cached || Response.error();
        }
      })(),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          return await fetch(req);
        } catch {
          return new Response(OFFLINE_HTML, {
            status: 503,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
      })(),
    );
  }
});

/* ---- Phone notifications (Web Push) ----
   The server POSTs an RFC 8291-encrypted JSON payload to the browser's push
   service; it lands here even when the app is closed. data.url is where a
   tap should take the student. */
self.addEventListener("push", (event) => {
  let data = { title: "StudyForge", body: "Tap to open StudyForge.", url: "/dashboard", tag: "studyforge" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch (e) {
    /* not JSON — keep the defaults */
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-96.png",
      tag: data.tag,
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // The server sends absolute URLs; the default is an in-app path. Both
  // resolve correctly against the SW origin.
  const raw = (event.notification.data && event.notification.data.url) || "/dashboard";
  const url = new URL(raw, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url === url && "focus" in client) return client.focus();
      }
      const open = windows.find((c) => c.url.startsWith(self.location.origin) && "focus" in c);
      if (open) {
        await open.focus();
        open.postMessage({ type: "sf-navigate", url: path });
        return;
      }
      return self.clients.openWindow(url);
    })(),
  );
});
