/**
 * Minimal `pg`-compatible client backed by better-sqlite3.
 *
 * Lets the existing seed / demo scripts run against SQLite without a rewrite:
 *   - `$1, $2 …` placeholders become SQLite `?1, ?2 …`
 *   - `now()` becomes `datetime('now')`, `::type` casts are dropped
 *   - `RETURNING`, `ON CONFLICT`, transactions all work natively
 *
 * Swap the import in a script from `pg` to this module and nothing else changes.
 */
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..", "..");

const Database = require("better-sqlite3");

const UUID_SQL = `(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', (abs(random()) % 4) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))))`;

/** Translate Postgres-flavoured SQL into SQLite. */
export function toSqlite(sql) {
  let s = sql;
  s = s.replace(/\bgen_random_uuid\s*\(\)/g, UUID_SQL);
  s = s.replace(/(?<!\.)\bnow\s*\(\)/g, "datetime('now')");
  s = s.replace(/::\s*[A-Za-z_][A-Za-z0-9_\[\]]*/g, "");
  s = s.replace(/\bILIKE\b/g, "LIKE");
  s = s.replace(/\bGREATEST\s*\(/g, "max(");
  s = s.replace(/\bCOALESCE\s*\(([^()]*?)\s+ANY\s*\(\s*\?(\d+)\s*\)/g, (m, left, n) => {
    return `COALESCE((SELECT ${left} FROM json_each(?${n}) je WHERE je.value = ${left.split(/\s+/).pop()}), 0)`;
  });
  // $1 -> ?1  (skip $$-quoted and dollar-tag strings, which scripts don't use)
  s = s.replace(/\$(\d+)/g, "?$1");
  return s;
}

function normalize(params) {
  return (params ?? []).map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    if (p instanceof Date) return p.toISOString().slice(0, 19).replace("T", " ");
    if (typeof p === "object") return JSON.stringify(p);
    return p;
  });
}

class StatementCache {
  constructor(db) {
    this.db = db;
    this.map = new Map();
  }
  get(sql) {
    let st = this.map.get(sql);
    if (!st) {
      st = this.db.prepare(sql);
      this.map.set(sql, st);
    }
    return st;
  }
}

/** Rewrite `?1,?2` into `?` in appearance order and reorder params to match. */
export function rewritePlaceholders(sql, params) {
  let out = "";
  const order = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      out += sql.slice(i, stop); i = stop; continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      out += sql.slice(i, stop); i = stop; continue;
    }
    if (c === "'" || c === '"') {
      const quote = c; let j = i + 1;
      while (j < n) {
        if (sql[j] === quote) { if (sql[j + 1] === quote) { j += 2; continue; } j += 1; break; }
        j += 1;
      }
      out += sql.slice(i, j); i = j; continue;
    }
    if (c === "?") {
      let j = i + 1, digits = "";
      while (j < n && sql[j] >= "0" && sql[j] <= "9") { digits += sql[j]; j += 1; }
      out += "?";
      order.push(digits === "" ? order.length + 1 : Number(digits));
      i = j; continue;
    }
    out += c; i += 1;
  }
  if (order.length === 0) return [sql, params];
  const reordered = order.map((k) => (k - 1 < params.length ? params[k - 1] : null));
  return [out, reordered];
}

export class Client {
  constructor(options = {}) {
    const url =
      typeof options === "string" ? options : options.connectionString || "";
    const match = /(?:sqlite|file):\/\/?(.+)$/.exec(url);
    this.file =
      process.env.SQLITE_PATH ||
      (match ? match[1] : join(ROOT, "studyforge.db"));
    this.db = null;
    this.stmts = null;
  }

  async connect() {
    if (this.db) return;
    this.db = new Database(this.file);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.stmts = new StatementCache(this.db);
  }

  async query(sql, params) {
    await this.connect();
    const translated = toSqlite(sql);
    const trimmed = translated.trim();

    // control statements
    if (/^(BEGIN|COMMIT|ROLLBACK|END)\b/i.test(trimmed)) {
      this.db.exec(trimmed);
      return { rows: [], rowCount: 0 };
    }

    const [sqlFinal, reordered] = rewritePlaceholders(translated, normalize(params));
    const translated2 = sqlFinal;
    const args = reordered;
    let isSelect =
      /^select\b/i.test(trimmed) ||
      /^with\b/i.test(trimmed) ||
      /\breturning\b/i.test(trimmed);

    const nParams = (translated2.match(/\?/g) || []).length;
    if (nParams !== args.length) {
      throw new Error(
        `param mismatch: ${nParams} placeholder(s) vs ${args.length} value(s)\nSQL: ${translated2.slice(0, 600)}`,
      );
    }
    try {
      if (isSelect) {
        const rows = this.stmts.get(translated2).all(...args);
        return { rows, rowCount: rows.length };
      }
      const info = this.stmts.get(translated2).run(...args);
      return { rows: [], rowCount: Number(info.changes) };
    } catch (err) {
      throw new Error(`${err.message}\nSQL: ${translated2.slice(0, 600)}\nparams: ${JSON.stringify(args).slice(0, 300)}`);
    }
  }

  async end() {
    this.db?.close();
    this.db = null;
    this.stmts = null;
  }
}

export class Pool {
  constructor(options = {}) {
    this.options = options;
    this.client = new Client(options);
  }
  async query(sql, params) {
    return this.client.query(sql, params);
  }
  async connect() {
    await this.client.connect();
    return this.client;
  }
  async end() {
    return this.client.end();
  }
}

export default { Client, Pool };
