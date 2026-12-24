/**
 * The local library: one SQLite file shared by the main process (the API)
 * and the parser process (which writes parsed documents). WAL lets one write
 * while the other reads.
 *
 * Sync-ready from the start, for cloud save later:
 * - ids are UUIDs made on this device, so rows never collide with another's;
 * - every row a reader can change has `updated_at`;
 * - deletions leave a row in `tombstones`, so they can be sent on;
 * - documents keep the PDF's `content_hash`, so devices can tell it's the same file.
 */
export type SqlValue = null | number | bigint | string | Uint8Array;

/** A prepared statement: the part of node:sqlite's `StatementSync` the core uses. */
export interface Statement {
  all(...params: SqlValue[]): unknown[];
  get(...params: SqlValue[]): unknown;
  run(...params: SqlValue[]): { changes: number | bigint };
}

/**
 * The library database: node:sqlite's `DatabaseSync` on desktop, an
 * expo-sqlite adapter on the phone (see apps/mobile/src/platform/db.ts).
 * Synchronous on both, so the API reads like plain code.
 */
export interface Db {
  prepare(sql: string): Statement;
  exec(sql: string): void;
}

const caseFolding = new WeakSet<Db>();

/**
 * Mark a database that has the `js_lower(text)` SQL function (JavaScript's
 * toLowerCase, which folds more than ASCII). Search narrows rows with it
 * where it exists, and scans the book in JavaScript where it doesn't.
 */
export function markCaseFolding(db: Db) {
  caseFolding.add(db);
}

export function hasCaseFolding(db: Db) {
  return caseFolding.has(db);
}

/**
 * Bump when the parser's output changes: books parsed by an older version are
 * parsed again when the app starts (see `pendingUploads`).
 * 2: index/contents entries, running footers, hyphenation, heading levels, tip boxes.
 */
export const PARSER_VERSION = 2;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE document_uploads (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    -- Reader-facing reason the PDF couldn't be read; null while queued/parsing or once parsed.
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX document_uploads_created_idx ON document_uploads (created_at);

  CREATE TABLE documents (
    id TEXT PRIMARY KEY REFERENCES document_uploads (id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    page_count INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    parser_version INTEGER NOT NULL,
    cover_color TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX documents_content_hash_idx ON documents (content_hash);

  -- Reading-ordered text (see assembleBlocks). Replaced as a whole when parsed again.
  CREATE TABLE document_blocks (
    document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    kind TEXT NOT NULL,
    level INTEGER,
    text TEXT NOT NULL,
    marks TEXT,
    page_start INTEGER NOT NULL,
    page_end INTEGER NOT NULL,
    words INTEGER NOT NULL,
    PRIMARY KEY (document_id, seq)
  ) WITHOUT ROWID;

  CREATE TABLE document_figures (
    document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    png BLOB NOT NULL,
    PRIMARY KEY (document_id, seq)
  );

  CREATE TABLE document_thumbnails (
    document_id TEXT PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    jpeg BLOB NOT NULL
  );

  CREATE TABLE bookmarks (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    label TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (document_id, seq)
  );

  CREATE TABLE highlights (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    start_seq INTEGER NOT NULL,
    start_offset INTEGER NOT NULL,
    end_seq INTEGER NOT NULL,
    end_offset INTEGER NOT NULL,
    quote TEXT NOT NULL,
    color TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX highlights_document_idx ON highlights (document_id, start_seq);
  CREATE INDEX highlights_created_idx ON highlights (created_at);

  CREATE TABLE reading_progress (
    document_id TEXT PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    "offset" INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  -- Kept when a document is deleted (document_id becomes null) so stats survive.
  CREATE TABLE reading_sessions (
    id TEXT PRIMARY KEY,
    document_id TEXT REFERENCES documents (id) ON DELETE SET NULL,
    started_at TEXT NOT NULL,
    last_active_at TEXT NOT NULL,
    active_seconds INTEGER NOT NULL DEFAULT 0,
    start_seq INTEGER NOT NULL,
    end_seq INTEGER NOT NULL,
    pages_read INTEGER NOT NULL DEFAULT 0,
    words_read INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX reading_sessions_started_idx ON reading_sessions (started_at);

  -- Deleted rows, for sync to pass deletions on.
  CREATE TABLE tombstones (
    entity TEXT NOT NULL,
    id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    PRIMARY KEY (entity, id)
  );

  -- Device id, cloud-save settings and sync cursors (cloud save is off for now).
  CREATE TABLE sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // Library folders: each PDF in at most one, flat (no nesting).
  `
  CREATE TABLE folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  -- On the upload, so a PDF can be filed while it's still being read.
  ALTER TABLE document_uploads ADD COLUMN folder_id TEXT REFERENCES folders (id) ON DELETE SET NULL;
  CREATE INDEX document_uploads_folder_idx ON document_uploads (folder_id);
  `,
  // Private PDFs are never offered to phones (see share.ts); everything else is.
  `
  ALTER TABLE document_uploads ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0;
  `,
];

/** Pragmas every connection needs; run once right after opening. */
export function configure(db: Db) {
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  // The parser's save transaction can hold the write lock for a moment.
  db.exec("PRAGMA busy_timeout = 15000");
  db.exec("PRAGMA synchronous = NORMAL");
}

/** Bring the schema up to date, and give a new library its device id. */
export function migrate(db: Db, newId: () => string) {
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
  );
  for (let v = version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  if (!getMeta(db, "device_id")) setMeta(db, "device_id", newId());
  if (!getMeta(db, "cloud_save")) setMeta(db, "cloud_save", "off");
}

/** Run `fn` in a write transaction (IMMEDIATE: takes the write lock up front). */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare("SELECT value FROM sync_meta WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setMeta(db: Db, key: string, value: string) {
  db.prepare(
    "INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

export function recordDeletion(db: Db, entity: string, id: string) {
  db.prepare(
    "INSERT INTO tombstones (entity, id, deleted_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET deleted_at = excluded.deleted_at",
  ).run(entity, id, nowIso());
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Typed helpers over untyped rows. */
export function all<T>(db: Db, sql: string, ...params: SqlValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function get<T>(db: Db, sql: string, ...params: SqlValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function run(db: Db, sql: string, ...params: SqlValue[]) {
  return db.prepare(sql).run(...params);
}
