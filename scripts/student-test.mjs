/**
 * Student simulation — drives the real whiteboard in a real browser, the
 * way a first-time user would: click Draw, scribble; click Type, write;
 * tap maths symbols mid-sentence; erase; reload; clear. Assertions on the
 * element counter (the whiteboard footer) prove each step end-to-end,
 * including persistence after reload.
 *
 *   node scripts/student-test.mjs
 */
import { chromium } from "playwright";
import fs from "node:fs";

const B = "https://studyforge.xyz";
const ROOM_NAME = "Physics board test";
let pass = 0;
let fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${extra ? " — " + extra : ""}`); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.setDefaultTimeout(20000);

try {
  /* ---------------------------------------------------------- login */
  await page.goto(`${B}/login`);
  await page.fill('input[type="email"]', "demo@studyforge.xyz");
  await page.fill('input[type="password"]', "StudyDemo123");
  await page.click('button[type="submit"]');
  await page.waitForURL(/dashboard|rooms|onboarding/);
  ok("login as demo student", true);

  /* --------------------------------------------------- create a room */
  const res = await page.request.post(`${B}/api/rooms`, {
    data: { name: ROOM_NAME, visibility: "public" },
  });
  const body = await res.json();
  const roomId = body.room?.id ?? body.roomId;
  ok("create a fresh room (clean board)", res.status() === 201 && roomId, JSON.stringify(body).slice(0, 80));
  const roomUrl = `${B}/rooms/${roomId}`;

  /* ------------------------------------------------------ open board */
  await page.goto(roomUrl);
  await page.waitForSelector("canvas");
  await page.waitForTimeout(2500); // let the websocket connect
  const footer = page.locator("text=/\\d+ elements?/").last();
  const count = async () => {
    const txt = (await footer.textContent()) ?? "";
    const m = /(\d+) elements?/.exec(txt);
    return m ? Number(m[1]) : -1;
  };
  const canvas = page.locator("canvas").first();
  const box = await canvas.boundingBox();
  ok("board loaded with a clean canvas", (await count()) === 0 && !!box, `count=${await count()}`);

  /* ------------------------------------------------ draw a stroke */
  await page.click('button[aria-label="Draw"]');
  const cx = box.x + box.width * 0.25;
  const cy = box.y + box.height * 0.35;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(cx + i * 12, cy + Math.sin(i) * 18);
  }
  await page.mouse.up();
  await page.waitForTimeout(600);
  const afterStroke = await count();
  ok("drew a squiggle with the pen", afterStroke === 1, `count=${afterStroke}`);

  /* ----------------------------------------- type + maths, no jump */
  await page.click('button[aria-label="Type"]');
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.3);
  const textarea = page.locator("textarea").first();
  await textarea.waitFor({ state: "visible" });
  await textarea.click();
  await textarea.type("v = u + at");
  const before = await textarea.boundingBox();

  await page.click('button[title="Maths symbols"]');
  await page.click('button:has-text("²")');
  await page.click('button:has-text("π")');
  await page.click('button:has-text("√")');
  await page.waitForTimeout(300);
  const after = await textarea.boundingBox();
  ok("maths symbols did NOT move the text box", before && after && Math.abs(before.x - after.x) < 2 && Math.abs(before.y - after.y) < 2,
    `before=(${before?.x},${before?.y}) after=(${after?.x},${after?.y})`);
  const draft = await textarea.inputValue();
  ok("symbols landed inside the sentence", draft.includes("²") && draft.includes("π") && draft.includes("√"), draft);

  const focused = await textarea.evaluate((el) => document.activeElement === el);
  ok("typing can continue after a maths tap (focus kept)", focused);

  await textarea.press("Enter");
  await page.waitForTimeout(600);
  const afterText = await count();
  ok("placed the typed text on the board", afterText === 2, `count=${afterText}`);

  /* --------------------------------------------------- erase the stroke */
  await page.click('button[aria-label="Erase"]');
  // tap directly on the squiggle — erasing must work on a click, not just a drag
  await page.mouse.click(cx + 60, cy);
  await page.waitForTimeout(700);
  const afterErase = await count();
  ok("eraser removed the stroke (single tap)", afterErase === 1, `count=${afterErase}`);

  /* ------------------------------------------- write a physics solution */
  await page.click('button[aria-label="Type"]');
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.55);
  const solution = page.locator("textarea").first();
  await solution.waitFor({ state: "visible" });
  await solution.click();
  await solution.type(
    "A car starts from rest and accelerates at 4.5 m/s² for 6 s.\n" +
    "u = 0, a = 4.5 m/s², t = 6 s\n" +
    "v = u + at = 0 + 4.5 × 6 = 27 m/s\n" +
    "s = ut + ½at² = ½ × 4.5 × 36 = 81 m",
  );
  await page.click('button[title="Maths symbols"]');
  await page.click('button:has-text("½")').catch(async () => {
    // ½ not on the palette — type it directly
    await solution.type("½");
  });
  await solution.press("Enter");
  await page.waitForTimeout(600);
  const afterSolution = await count();
  ok("typed a full physics solution onto the board", afterSolution === 2, `count=${afterSolution}`);

  /* ------------------------------------------------------ reload (persistence) */
  await page.reload();
  await page.waitForSelector("canvas");
  await page.waitForTimeout(2500);
  const afterReload = await count();
  ok("erase + text SURVIVED a reload (persisted, not optimistic)", afterReload === 2, `count=${afterReload}`);

  await page.screenshot({ path: "/home/user/whiteboard-student-test/physics-solution.png", fullPage: false });

  /* ------------------------------------------- AI class recap (chat panel) */
  try {
    await page.click('button:has-text("AI recap of this class")');
    const card = page.locator("text=Class recap").first();
    await card.waitFor({ state: "visible", timeout: 45_000 });
    const recapText = (await card.locator("xpath=..").textContent().catch(() => "")) || "";
    ok("AI posted a class recap into the chat", recapText.trim().length > 100, recapText.slice(0, 90));
    await page.screenshot({ path: "/home/user/whiteboard-student-test/ai-recap.png", fullPage: false });
  } catch (err) {
    ok("AI posted a class recap into the chat", false, err instanceof Error ? err.message : String(err));
  }

  /* ------------------------------------------------------ undo + clear */
  await page.click('button[aria-label="Undo my last mark"]');
  await page.waitForTimeout(700);
  const afterUndo = await count();
  ok("undo removed the last element", afterUndo === 1, `count=${afterUndo}`);

  page.once("dialog", (d) => d.accept());
  await page.click('button[aria-label="Clear board"]');
  await page.waitForTimeout(800);
  const afterClear = await count();
  ok("clear emptied the board", afterClear === 0, `count=${afterClear}`);

  await page.reload();
  await page.waitForSelector("canvas");
  await page.waitForTimeout(2000);
  ok("clear persisted after reload", (await count()) === 0, `count=${await count()}`);

  /* phone viewport smoke: buttons all visible, no sideways scroll */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(roomUrl);
  await page.waitForSelector("canvas");
  await page.waitForTimeout(1500);
  const toolbar = page.locator("div.flex-flex-wrap, div[class*='flex-wrap']").first();
  const toolbarBox = await toolbar.boundingBox().catch(() => null);
  const allToolsVisible = await page.locator('button[aria-label="Erase"]').isVisible();
  ok("phone: every tool button still visible (wrap, no scroll-away)", allToolsVisible && !!toolbarBox);
  await page.screenshot({ path: "/home/user/whiteboard-student-test/phone-view.png", fullPage: false });
} catch (err) {
  fail++;
  console.log(`  CRASH ${err instanceof Error ? err.message : String(err)}`);
  await page.screenshot({ path: "/home/user/whiteboard-student-test/crash.png" }).catch(() => {});
} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
}
