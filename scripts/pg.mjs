#!/usr/bin/env node
/**
 * Local development PostgreSQL — real PostgreSQL server using embedded binaries.
 * No root required. Data lives OUTSIDE the repo in ~/.studyforge-pgdata/
 * (kept out of the project so Turbopack/Next never watch Postgres WAL files).
 *
 * Usage:
 *   node scripts/pg.mjs start    # start server (idempotent) + ensure database exists
 *   node scripts/pg.mjs stop
 *   node scripts/pg.mjs status
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const require = createRequire(join(ROOT, "package.json"));

// Default outside the project root: Postgres writes constantly, and a data
// directory inside the repo makes Turbopack watch WAL/checkpoint churn forever.
const DATA_DIR = process.env.PGDATA_DIR || join(homedir(), ".studyforge-pgdata");
const PORT = Number(process.env.PGPORT || 5433);
const USER = "postgres";
const PASSWORD = "postgres";
const DB_NAME = "studyforge";

function findBinaries() {
  const candidates = [
    () => require.resolve("@embedded-postgres/linux-x64/native/bin/initdb"),
    () => join(ROOT, "node_modules", "@embedded-postgres", "linux-x64", "native", "bin", "initdb"),
  ];
  for (const fn of candidates) {
    try {
      const p = fn();
      if (existsSync(p)) return dirname(p);
    } catch {
      /* try next */
    }
  }
  return null;
}

const cmd = process.argv[2] || "status";

async function main() {
  const bin = findBinaries();
  if (!bin) {
    console.error("PostgreSQL binaries not found. Run: npm install embedded-postgres");
    process.exit(1);
  }
    const { execFileSync } = await import("node:child_process");
  const pg_ctl = join(bin, "pg_ctl");
  const initdb = join(bin, "initdb");

  const isRunning = () => {
    try {
      execFileSync(pg_ctl, ["-D", DATA_DIR, "status"], { stdio: "pipe" });
      return true;
    } catch {
      return false;
    }
  };

  if (cmd === "status") {
    console.log(isRunning() ? `PostgreSQL running on port ${PORT}` : "PostgreSQL stopped");
    return;
  }

  if (cmd === "stop") {
    if (!isRunning()) return console.log("Already stopped.");
    execFileSync(pg_ctl, ["-D", DATA_DIR, "-m", "fast", "stop"], { stdio: "inherit" });
    console.log("Stopped.");
    return;
  }

  if (cmd === "start") {
    if (isRunning()) {
      console.log(`Already running on port ${PORT}`);
    } else {
      if (!existsSync(DATA_DIR)) {
        mkdirSync(DATA_DIR, { recursive: true });
        console.log("Initialising new PostgreSQL data directory...");
        execFileSync(initdb, ["-D", DATA_DIR, "-U", USER, "--auth=trust", "--encoding=UTF8"], {
          stdio: ["ignore", "pipe", "pipe"],
        });
      }
      // Optimise for a small dev sandbox
      const conf = join(DATA_DIR, "postgresql.conf");
      try {
        const fs = await import("node:fs");
        let text = fs.readFileSync(conf, "utf8");
        const overrides = [
          ["^#?port\\s*=.*", `port = ${PORT}`],
          ["^#?listen_addresses\\s*=.*", "listen_addresses = '127.0.0.1'"],
          ["^#?max_connections\\s*=.*", "max_connections = 50"],
          ["^#?shared_buffers\\s*=.*", "shared_buffers = 64MB"],
        ];
        for (const [pattern, repl] of overrides) {
          const re = new RegExp(pattern, "m");
          text = re.test(text) ? text.replace(re, repl) : `${text}\n${repl}\n`;
        }
        fs.writeFileSync(conf, text);
      } catch (e) {
        console.warn("Could not tune postgresql.conf:", e.message);
      }
      execFileSync(pg_ctl, ["-D", DATA_DIR, "-l", join(DATA_DIR, "server.log"), "-w", "start"], {
        stdio: "inherit",
      });
      console.log(`PostgreSQL started on port ${PORT}`);
    }

    // Ensure the application database exists (no psql binary in embedded package)
    const { default: pg } = await import("pg");
    const admin = new pg.Client({
      host: "127.0.0.1",
      port: PORT,
      user: USER,
      database: "postgres",
    });
    await admin.connect();
    const res = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME]);
    if (res.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${DB_NAME}"`);
      console.log(`Created database "${DB_NAME}"`);
    } else {
      console.log(`Database "${DB_NAME}" ready`);
    }
    await admin.end();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
