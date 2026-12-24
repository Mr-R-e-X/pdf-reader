import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { configure, markCaseFolding, migrate, type Db } from "@pdf-reader/local-core";

export * from "@pdf-reader/local-core/db";

/**
 * Open (creating if needed) and migrate the library at `path` (":memory:"
 * for tests). One SQLite file shared by the main process (the API) and the
 * parser process (which writes parsed documents); WAL lets one write while
 * the other reads. The schema lives in @pdf-reader/local-core.
 */
export function openDatabase(path: string): Db {
  const db = new DatabaseSync(path);
  configure(db);
  // SQLite's lower() folds ASCII only; search must fold like searchBlocks does.
  db.function("js_lower", { deterministic: true }, (text) =>
    typeof text === "string" ? text.toLowerCase() : text,
  );
  markCaseFolding(db);
  migrate(db, randomUUID);
  return db;
}
