/**
 * Room VOICE end-to-end test: two different users in one public room, both
 * join voice with a fake microphone (Chromium fake media device), and must
 * end up hearing each other — a real P2P WebRTC link through the site's own
 * WebSocket signaling.
 *
 *   xvfb-run -a node scripts/voicetest.mjs
 */
import { chromium } from "playwright";

const BASE = "https://studyforge.xyz";

// throwaway user so the two peers have different ids (rtc routes by userId)
const email = `sf-voice-${Date.now()}@studyforge.xyz`;
const reg = await (
  await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "VoiceTest123!", displayName: "Voice Tester" }),
  })
).json();
console.log("registered throwaway:", email, reg.user?.id ? "ok" : JSON.stringify(reg).slice(0, 100));

const browser = await chromium.launch({
  headless: false,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});

async function loginCtx(creds, label) {
  const ctx = await browser.newContext();
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await ctx.request.post(`${BASE}/api/auth/login`, { data: creds });
    const raw = res.headers()["set-cookie"] ?? "";
    for (const c of raw.split(/,(?=[^;]+=)/)) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      if (eq < 1) continue;
      await ctx.addCookies([{ name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), domain: "studyforge.xyz", path: "/" }]);
    }
    // verify the session actually took before trusting it
    const probe = await ctx.request.get(`${BASE}/api/profile`);
    console.log(`login ${label} attempt ${attempt}: ${res.status()} → profile ${probe.status()}`);
    if (probe.status() === 200) return { ctx, ok: true };
  }
  return { ctx, ok: false };
}

const a = await loginCtx({ email: "demo@studyforge.xyz", password: "StudyDemo123" }, "A");
const b = await loginCtx({ email, password: "VoiceTest123!" }, "B");
if (!a.ok || !b.ok) {
  console.log("LOGIN FAILED — aborting");
  await browser.close();
  process.exit(1);
}

// onboard B (fresh accounts are redirected to /onboarding until they do)
{
  const onb = await b.ctx.request.post(`${BASE}/api/onboarding`, {
    headers: { "content-type": "application/json" },
    data: { examIds: ["2d5b767e-047c-4df4-b5a2-e0bfffabc76b"], subjects: ["fc5aeed8-03b4-4636-8b73-c70a08850180"], goals: ["pass JAMB"], academicLevel: "SS3", examTrack: "JAMB" },
  });
  const onbBody = await onb.json().catch(() => ({}));
  console.log("onboard B:", onb.status(), JSON.stringify(onbBody).slice(0, 150));
}

const pageA = await a.ctx.newPage();
const pageB = await b.ctx.newPage();

// rtc signaling capture — MUST be attached before navigation so no frame is missed
const rtcFrames = { A: [], B: [] };
for (const [p, who] of [
  [pageA, "A"],
  [pageB, "B"],
]) {
  p.on("websocket", (ws) => {
    ws.on("framesent", (f) => {
      try {
        const m = JSON.parse(f.payload.toString());
        if (m.t === "rtc") rtcFrames[who].push(`> ${m.data?.sdp?.type ?? "ice"} to ${String(m.to ?? "").slice(0, 6)}`);
      } catch {}
    });
    ws.on("framereceived", (f) => {
      try {
        const m = JSON.parse(f.payload.toString());
        if (m.t === "rtc") rtcFrames[who].push(`< ${m.data?.sdp?.type ?? "ice"} from ${String(m.from ?? "").slice(0, 6)}`);
      } catch {}
    });
  });
}

// user A creates a public room through the API (the modal UI is not under test)
const createRes = await a.ctx.request.post(`${BASE}/api/rooms`, {
  headers: { "content-type": "application/json" },
  data: { name: "Voice test room", visibility: "public" },
});
const createData = await createRes.json().catch(() => ({}));
const roomId = createData.room?.id;
console.log("room created:", createRes.status(), roomId ?? JSON.stringify(createData).slice(0, 120));

await pageA.goto(`${BASE}/rooms/${roomId}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await pageB.goto(`${BASE}/rooms/${roomId}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await pageA.waitForTimeout(4000);
await pageB.waitForTimeout(4000);

for (const [p, who] of [
  [pageA, "A"],
  [pageB, "B"],
]) {
  try {
    await p.click('button:has-text("Join voice")', { timeout: 20000 });
  } catch {
    const body = await p.evaluate(() => document.body.innerText.slice(0, 250)).catch(() => "?");
    console.log(`[diag ${who}] click failed. URL: ${p.url()}`);
    console.log(`[diag ${who}] body: ${JSON.stringify(body)}`);
    throw new Error("click failed");
  }
  await p.waitForTimeout(1500);
}
console.log("both clicked Join voice");

await pageA.waitForTimeout(12000);

async function audioState(p) {
  return p.evaluate(() => {
    const els = [...document.querySelectorAll("audio[data-peer]")];
    return els.map((el) => {
      const s = el.srcObject;
      const tracks = s ? s.getAudioTracks() : [];
      return {
        peer: el.dataset.peer,
        hasStream: !!s,
        liveTracks: tracks.filter((t) => t.readyState === "live").length,
      };
    });
  });
}
async function uiState(p) {
  const txt = await p.evaluate(() => document.body.innerText);
  return { micOn: txt.includes("Mic on"), leave: txt.includes("Leave") };
}

console.log("rtc frames A:", JSON.stringify(rtcFrames.A));
console.log("rtc frames B:", JSON.stringify(rtcFrames.B));
console.log("A peers:", JSON.stringify(await pageA.evaluate(() => window.__sfVoice?.peers?.() ?? "n/a (handle removed from prod)")));
console.log("B peers:", JSON.stringify(await pageB.evaluate(() => window.__sfVoice?.peers?.() ?? "n/a (handle removed from prod)")));
console.log("A detail:", JSON.stringify(await pageA.evaluate(() => window.__sfVoice?.detail?.() ?? "n/a (handle removed from prod)")));
console.log("B detail:", JSON.stringify(await pageB.evaluate(() => window.__sfVoice?.detail?.() ?? "n/a (handle removed from prod)")));
console.log("A mic:", JSON.stringify(await pageA.evaluate(() => window.__sfVoice?.mic?.() ?? "n/a (handle removed from prod)")));
console.log("B mic:", JSON.stringify(await pageB.evaluate(() => window.__sfVoice?.mic?.() ?? "n/a (handle removed from prod)")));
const aState = await audioState(pageA);
const bState = await audioState(pageB);
console.log("A hears:", JSON.stringify(aState));
console.log("B hears:", JSON.stringify(bState));
console.log("A ui:", JSON.stringify(await uiState(pageA)));
console.log("B ui:", JSON.stringify(await uiState(pageB)));

await a.ctx.close();
await b.ctx.close();
await browser.close();

const pass =
  aState.length > 0 && aState[0].liveTracks > 0 && bState.length > 0 && bState[0].liveTracks > 0;
console.log(pass ? "\nROOM VOICE TEST: PASS — live audio both directions" : "\nROOM VOICE TEST: FAIL");
console.log("CLEANUP_USER=" + email);
process.exit(pass ? 0 : 1);
