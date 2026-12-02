// Vite plugin: serves POST /api/query, which runs SQL against the local DuckDB
// file with native DuckDB in the dev server's Node process. The browser only
// ever receives query results, never the database file itself.
//
// Request:  { "sql": "SELECT ... WHERE match_id = $1", "params": [146185989] }
// Response: { "columns": [...], "rows": [{...}], "truncated": false }

import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { DuckDBInstance, DuckDBTypeId } from "@duckdb/node-api";
import type { DuckDBResultReader, DuckDBValue } from "@duckdb/node-api";
import type { Connect, Plugin } from "vite";

// Results larger than this are cut off (and flagged `truncated`), so a stray
// `SELECT * FROM player_ticks` can't send millions of rows to the browser
// (50k rows of player_ticks is already ~65 MB of JSON). Aggregate in SQL.
const MAX_ROWS = 500_000;

const BIG_INT_TYPES = new Set<DuckDBTypeId>([
  DuckDBTypeId.BIGINT,
  DuckDBTypeId.UBIGINT,
  DuckDBTypeId.HUGEINT,
  DuckDBTypeId.UHUGEINT,
]);

export function duckdbApi(options: { dbPath: string }): Plugin {
  // The database is opened while at least one query is running and closed as
  // soon as none are, so addMatch.py can take its write lock between queries.
  let instance: Promise<DuckDBInstance> | null = null;
  let active = 0;

  async function open(dbPath: string): Promise<DuckDBInstance> {
    const db = await DuckDBInstance.create(dbPath, { access_mode: "READ_ONLY" });
    // These settings are instance-wide, and once the configuration is locked
    // it can't be SET again, so apply them once here rather than per query.
    // Read-only already blocks writes; this also blocks reading or writing
    // other files on disk (read_csv('/etc/passwd'), COPY ... TO, ATTACH).
    // (Passing enable_external_access to create() would block opening the
    // database file itself, so it's set after opening.)
    const setup = await db.connect();
    try {
      await setup.run("SET enable_external_access = false");
      await setup.run("SET lock_configuration = true");
    } catch (err) {
      setup.closeSync();
      db.closeSync();
      throw err;
    }
    setup.closeSync();
    return db;
  }

  async function acquire(dbPath: string): Promise<DuckDBInstance> {
    active++;
    instance ??= open(dbPath);
    try {
      return await instance;
    } catch (err) {
      instance = null;
      active--;
      throw err;
    }
  }

  function release() {
    if (--active > 0 || !instance) return;
    const closing = instance;
    instance = null;
    closing.then((db) => db.closeSync()).catch(() => {});
  }

  async function runQuery(dbPath: string, sql: string, params: DuckDBValue[] | Record<string, DuckDBValue> | undefined, req: IncomingMessage) {
    const db = await acquire(dbPath);
    const conn = await db.connect();
    // Stop the query if the browser goes away (page reload, aborted fetch).
    const onClose = () => conn.interrupt();
    req.on("close", onClose);
    let reader: DuckDBResultReader | undefined;
    try {
      const r = (reader = await conn.streamAndReadUntil(sql, MAX_ROWS + 1, params));
      const columns = r.columnNames();
      const bigIntColumns = columns.filter((_, i) => BIG_INT_TYPES.has(r.columnTypeId(i)));
      const rows = r.getRowObjectsJson().slice(0, MAX_ROWS) as Record<string, unknown>[];

      // JSON has no 64-bit ints, so DuckDB sends BIGINTs (COUNT(*), match_id, ...)
      // as strings. Turn them back into numbers when that loses nothing.
      for (const row of rows) {
        for (const col of bigIntColumns) {
          const n = Number(row[col]);
          if (Number.isSafeInteger(n)) row[col] = n;
        }
      }
      return { columns, rows, truncated: r.currentRowCount > MAX_ROWS };
    } finally {
      req.off("close", onClose);
      // A truncated (unfinished) streaming result keeps the file locked even
      // after the connection and instance close, so close it explicitly.
      reader?.closeSync();
      conn.closeSync();
      release();
    }
  }

  async function readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  }

  function send(res: ServerResponse, status: number, body: unknown) {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  }

  function middleware(dbPath: string): Connect.NextHandleFunction {
    return async (req, res, next) => {
      if (req.url !== "/api/query") return next();
      if (req.method !== "POST") return send(res, 405, { error: "Use POST" });

      let sql: unknown, params: unknown;
      try {
        ({ sql, params } = JSON.parse(await readBody(req)));
      } catch {
        return send(res, 400, { error: "Body must be JSON: { sql, params? }" });
      }
      if (typeof sql !== "string" || !sql.trim()) {
        return send(res, 400, { error: "`sql` must be a non-empty string" });
      }

      try {
        const result = await runQuery(dbPath, sql, params as DuckDBValue[] | undefined, req);
        send(res, 200, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // A lock error means addMatch.py has the database open for writing.
        const status = /could not set lock/i.test(message) ? 503 : 400;
        if (!res.writableEnded) send(res, status, { error: message });
      }
    };
  }

  let resolvedPath = options.dbPath;
  return {
    name: "duckdb-api",
    configResolved(config) {
      resolvedPath = path.resolve(config.root, options.dbPath);
    },
    configureServer(server) {
      server.middlewares.use(middleware(resolvedPath));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(resolvedPath));
    },
  };
}
