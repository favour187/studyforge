#!/usr/bin/env node
/**
 * Local development orchestrator: PostgreSQL → migrations → realtime server → Next.js.
 * Usage: npm run dev:all
 */
import { spawn, spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", ...opts });
}

console.log("▸ Starting PostgreSQL…");
const pg = run(process.execPath, ["scripts/pg.mjs", "start"]);
if (pg.status !== 0) {
  console.error("PostgreSQL failed to start.");
  process.exit(1);
}

console.log("▸ Applying migrations…");
const mig = run(process.execPath, ["scripts/migrate.mjs"]);
if (mig.status !== 0) process.exit(1);

const children = [];
function start(name, cmd, args, env = {}) {
  const child = spawn(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const prefix = `[${name}]`;
  const pipe = (stream, target) => {
    stream.setEncoding("utf8");
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) target.write(`${prefix} ${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => console.log(`${prefix} exited with code ${code}`));
  children.push(child);
  return child;
}

console.log("▸ Starting realtime WebSocket server…");
start("realtime", "npx", ["tsx", "server/realtime.ts"]);

console.log("▸ Starting Next.js…");
start("next", "npx", ["next", "dev"]);

function shutdown() {
  for (const c of children) {
    try {
      c.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
