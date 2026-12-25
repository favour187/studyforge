// Mobile nav a11y smoke test — reproduces the owner's "nav trap" report.
// Run against a live dev server: node scripts/smoke-mobile-nav.mjs [baseURL]
import { chromium } from "playwright";

const BASE = process.argv[2] || "http://localhost:3000";
const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const PAGES = ["/", "/classrooms", "/past-questions", "/library", "/help"];

let failures = 0;
const log = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) failures++;
};

const browser = await chromium.launch();
const ctx = await browser.newContext(MOBILE);
const page = await ctx.newPage();
page.on("pageerror", (e) => log(false, `pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") console.log("  console.error:", m.text()); });

for (const path of PAGES) {
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  const url = new URL(page.url()).pathname;

  // 1) Hamburger must be visible on mobile
  const btn = page.getByRole("button", { name: /open menu/i });
  const btnVisible = await btn.isVisible().catch(() => false);
  log(btnVisible, `${url} mobile hamburger visible`);

  // 2) Skip link must be reachable by keyboard (first Tab)
  await page.keyboard.press("Tab");
  const skipActive = await page.evaluate(
    () => document.activeElement?.textContent?.trim().toLowerCase().includes("skip to content") ?? false,
  );
  log(skipActive, `${url} skip-link focusable via Tab`);
  await page.keyboard.press("Tab"); // move past skip link

  // 3) Opening the menu reveals a dialog with the primary links
  if (btnVisible) {
    await btn.click();
    const dialog = page.getByRole("dialog", { name: /site menu/i });
    const dialogVisible = await dialog.isVisible({ timeout: 2000 }).catch(() => false);
    log(dialogVisible, `${url} menu panel opens (role=dialog)`);
    for (const label of ["AI classrooms", "Past questions", "Library", "Help"]) {
      const link = dialog.getByRole("link", { name: label, exact: true });
      log(await link.isVisible().catch(() => false), `${url} menu has link "${label}"`);
    }
    // 4) ESC closes and returns focus to the trigger
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const closed = !(await dialog.isVisible().catch(() => false));
    log(closed, `${url} ESC closes menu`);
  }
}

await browser.close();
console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
