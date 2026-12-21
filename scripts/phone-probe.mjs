/**
 * Phone-conditions probe for the exams flow: real Chromium, 390x844,
 * Slow-3G network emulation + 4x CPU throttle. Prints per-page timings
 * and every network request, so "the exams page barely opens" becomes
 * a number we can fix.
 */
import { chromium } from "playwright";

const BASE = "https://studyforge.xyz";
const out = [];

const t0 = Date.now();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();

// Slow 3G: 400kbps down, 50kbps... use standard presets via CDP
const cdp = await ctx.newCDPSession(page);
await cdp.send("Network.emulateNetworkConditions", {
  offline: false,
  latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (150 * 1024) / 8,
});
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

const requests = [];
page.on("response", async (res) => {
  const url = res.url();
  if (url.startsWith("data:")) return;
  try {
    requests.push({ url, status: res.status(), size: (await res.body().catch(() => new Uint8Array())).length, at: Date.now() - t0 });
  } catch { requests.push({ url, status: res.status(), size: 0, at: Date.now() - t0 }); }
});

async function measure(label, url, { click = false } = {}) {
  const start = Date.now();
  if (click) {
    await page.click(click, { timeout: 60_000 });
    await page.waitForURL(url, { timeout: 60_000 });
  } else {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  }
  const dcl = Date.now() - start;
  await page.waitForLoadState("load", { timeout: 60_000 }).catch(() => {});
  const loaded = Date.now() - start;
  const idle = await page.waitForLoadState("networkidle", { timeout: 20_000 }).then(() => Date.now() - start, () => "never (still fetching)");
  console.log(`${label}`);
  console.log(`   DOMContentLoaded: ${(dcl / 1000).toFixed(1)}s · load: ${(loaded / 1000).toFixed(1)}s · network idle: ${typeof idle === "number" ? (idle / 1000).toFixed(1) + "s" : idle}`);
  const html = await page.content();
  console.log(`   rendered HTML: ${(html.length / 1024).toFixed(0)} KB · visible text starts: ${html.indexOf("JAMB") > -1 ? "yes" : "CHECK"}`);
}

// API login (form clicks don't work before hydration under throttle —
// which is itself the first finding).
{
  const res = await ctx.request.post(`${BASE}/api/auth/login`, {
    data: { email: "demo@studyforge.xyz", password: "StudyDemo123" },
  });
  const raw = res.headers()["set-cookie"] ?? "";
  for (const c of raw.split(/,(?=[^;]+=)/)) {
    const [pair] = c.split(";");
    const eq = pair.indexOf("=");
    if (eq < 1) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    await ctx.addCookies([{ name, value, domain: "studyforge.xyz", path: "/" }]);
  }
}

await measure("EXAMS LIST  /exams", `${BASE}/exams`);
await measure("EXAM PAGE   /exams/waec (click)", `**/exams/waec**`, { click: 'a[href="/exams/waec"]' });
await measure("SUBJECT     /exams/waec/… (click first subject)", `**/exams/waec/*`, { click: 'a[href*="/exams/waec/"]:not([href$="/exams/waec"]) >> nth=0' });

await measure("REVISIT 1 /exams (service worker warm)", `${BASE}/exams`);
await measure("REVISIT 2 /exams (cache fully warm)", `${BASE}/exams`);

console.log("\nRequests over Slow-3G (non-static, then biggest):");
const totalBytes = requests.reduce((s, r) => s + r.size, 0);
console.log(`  total transferred: ${(totalBytes / 1024).toFixed(0)} KB across ${requests.length} requests`);
for (const r of [...requests].sort((a, b) => b.size - a.size).slice(0, 10)) {
  console.log(`  ${r.size / 1024 > 1 ? (r.size / 1024).toFixed(0) + "KB" : r.size + "B"}  [${r.status}] +${(r.at / 1000).toFixed(1)}s  ${r.url.replace(BASE, "")}`);
}

await browser.close();
