import { configure, migrate, type Db, type SqlValue, type Statement } from "@pdf-reader/local-core";
import * as Crypto from "expo-crypto";
import {
  openDatabaseSync,
  type SQLiteBindValue,
  type SQLiteDatabase,
  type SQLiteStatement,
} from "expo-sqlite";

/**
 * The library database on the phone: expo-sqlite's synchronous API behind
 * the `Db` shape @pdf-reader/local-core uses (node:sqlite's on desktop).
 * Prepared statements are kept and reused per SQL text.
 */
export function openLibrary(name = "margin.db"): Db {
  const native = openDatabaseSync(name);
  const db = adapt(native);
  configure(db);
  migrate(db, () => Crypto.randomUUID());
  return db;
}

const MAX_CACHED = 128;

function adapt(native: SQLiteDatabase): Db {
  const cache = new Map<string, SQLiteStatement>();

  function statement(sql: string): SQLiteStatement {
    const hit = cache.get(sql);
    if (hit) {
      // Most recently used last.
      cache.delete(sql);
      cache.set(sql, hit);
      return hit;
    }
    const created = native.prepareSync(sql);
    cache.set(sql, created);
    if (cache.size > MAX_CACHED) {
      const [oldest, stale] = cache.entries().next().value as [string, SQLiteStatement];
      cache.delete(oldest);
      stale.finalizeSync();
    }
    return created;
  }

  function bind(params: SqlValue[]): SQLiteBindValue[] {
    return params.map((p) => (typeof p === "bigint" ? Number(p) : p));
  }

  function execute<T>(
    sql: string,
    params: SqlValue[],
    read: (r: { getAllSync(): T[]; getFirstSync(): T | null; changes: number }) => unknown,
  ) {
    const result = statement(sql).executeSync<T>(bind(params));
    try {
      return read(
        result as unknown as { getAllSync(): T[]; getFirstSync(): T | null; changes: number },
      );
    } finally {
      result.resetSync();
    }
  }

  return {
    prepare(sql): Statement {
      return {
        all: (...params) => execute(sql, params, (r) => r.getAllSync()) as unknown[],
        get: (...params) => (execute(sql, params, (r) => r.getFirstSync()) ?? undefined) as unknown,
        run: (...params) => ({ changes: execute(sql, params, (r) => r.changes) as number }),
      };
    },
    exec(sql) {
      native.execSync(sql);
    },
  };
}
