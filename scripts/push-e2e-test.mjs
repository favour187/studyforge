/**
 * Web Push end-to-end proof: a real Chromium subscribes through the real
 * push service, the deployed worker sends a real RFC 8291-encrypted push
 * (the daily digest sweep), and the browser must receive and display the
 * notification with the right tap-through URL.
 *
 *   node scripts/push-e2e-test.mjs
 */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const BASE = "https://studyforge.xyz";
const TOKEN = readFileSync("/home/user/.sf-admin-token", "utf8").trim();

// Two Playwright/Chromium quirks make this test non-obvious:
// 1. headless blocks push ENROLLMENT at the profile level → run headed
//    under Xvfb;
// 2. a normal Playwright context is an INCOGNITO window, and Chrome refuses
//    push subscriptions in incognito → use a persistent profile.
// Also needs a notification daemon (scripts/../notifyd) on a session bus,
// hence the full harness: dbus-run-session + notifyd + xvfb-run.
const browser = await chromium.launchPersistentContext("/home/user/.pw-push-profile", {
  headless: false,
  permissions: ["notifications"],
  viewport: { width: 1280, height: 900 },
});
const ctx = browser;
const page = (ctx.pages() && ctx.pages()[0]) || (await ctx.newPage());

// API login → cookies (same pattern as phone-probe)
{
  const res = await ctx.request.post(`${BASE}/api/auth/login`, {
    data: { email: "demo@studyforge.xyz", password: "StudyDemo123" },
  });
  const raw = res.headers()["set-cookie"] ?? "";
  for (const c of raw.split(/,(?=[^;]+=)/)) {
    const [pair] = c.split(";");
    const eq = pair.indexOf("=");
    if (eq < 1) continue;
    await ctx.addCookies([{ name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), domain: "studyforge.xyz", path: "/" }]);
  }
  console.log("login:", res.status());
}

await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });

// Headless quirk: context-creation permission grants don't stick for
// notifications — an explicit origin-scoped grant after navigation does.
await ctx.grantPermissions(["notifications"], { origin: BASE }).catch(() => {});
await page.waitForLoadState("load", { timeout: 30_000 }).catch(() => {});
await page.waitForTimeout(2500);

// Subscribe this browser through the real push service + register with the app
const subInfo = await page.evaluate(async () => {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return { error: "no push support" };
  const permission = await Notification.requestPermission();
  const reg = await navigator.serviceWorker.ready;
  const keyRes = await fetch("/api/push/key");
  const { publicKey } = await keyRes.json();
  if (!publicKey) return { error: "no server key" };
  const pad = "=".repeat((4 - (publicKey.length % 4)) % 4);
  const b64 = (publicKey + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const applicationServerKey = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) applicationServerKey[i] = raw.charCodeAt(i);
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const j = sub.toJSON();
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }),
  });
  return { permission, endpoint: j.endpoint.slice(0, 55) + "…", subscribed: res.ok };
});
console.log("subscribe:", JSON.stringify(subInfo));
if (subInfo.error) {
  await browser.close();
  process.exit(1);
}

// Trigger the real digest sweep (admin force) — it pushes to every subscriber
const notifyRes = await ctx.request.post(`${BASE}/api/admin/notify`, {
  headers: { authorization: `Bearer ${TOKEN}` },
  data: { force: true },
});
console.log("admin notify:", notifyRes.status(), JSON.stringify(await notifyRes.json()));

// Wait for the browser to receive and show the notification
const notif = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const list = await reg.getNotifications();
    if (list.length) {
      return list.map((n) => ({ title: n.title, body: n.body, url: n.data && n.data.url, tag: n.tag }));
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return [];
});
console.log("notifications shown in browser:", JSON.stringify(notif, null, 2));

// Cleanup: forget this test device
await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    await sub.unsubscribe();
  }
});
await browser.close();

const pass = notif.length > 0 && notif.some((n) => typeof n.url === "string" && n.url.endsWith("/planner"));
console.log(pass ? "\nPUSH E2E: PASS — real notification received, tap target /planner" : "\nPUSH E2E: FAIL");
process.exit(pass ? 0 : 1);
