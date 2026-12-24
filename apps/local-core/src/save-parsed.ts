import { countWords } from "@pdf-reader/shared";
import { base64ToBytes } from "./bytes.ts";
import { get, nowIso, PARSER_VERSION, run, transaction, type Db } from "./db.ts";
import { readTextIndex, remapPositions } from "./remap-positions.ts";

export const UNREADABLE_PDF = "This PDF is invalid or password-protected.";
export const PROCESSING_FAILED = "Couldn’t process this PDF.";

/** pdf.js errors that mean the file itself can't be read (not worth retrying). */
const UNREADABLE_ERRORS = ["InvalidPDFException", "PasswordException", "FormatError"];

/** The reader-facing message for a parse that threw (or a pdf.js error name). */
export function parseFailureMessage(error: unknown): string {
  const name = typeof error === "string" ? error : error instanceof Error ? error.name : "";
  return UNREADABLE_ERRORS.includes(name) ? UNREADABLE_PDF : PROCESSING_FAILED;
}

/** One block of reading text, as `assembleBlocks` (apps/pdf-reader) makes it. */
export type ParsedBlock = {
  seq: number;
  kind: string;
  level?: number;
  text: string;
  marks?: unknown[];
  figure?: { page: number; index: number; width: number; height: number };
  pageStart: number;
  pageEnd: number;
};

/**
 * Everything the parser made from one PDF. It's plain data, so it can come
 * from another process (desktop) or a WebView (phone) as JSON.
 */
export type ParsedUpload = {
  pageCount: number;
  blocks: ParsedBlock[];
  /** Figure PNGs, base64, by `"<page>:<index>"`. */
  figures: Record<string, string>;
  thumbnail: { width: number; height: number; jpeg: Uint8Array } | null;
};

export type ProcessResult =
  | { status: "completed"; pageCount: number; blockCount: number; figureCount: number }
  | { status: "skipped" }
  | { status: "failed"; error: string };

/** The upload to parse, or null when there's nothing to do (deleted, failed, current). */
export function uploadToParse(db: Db, uploadId: string) {
  const upload = get<{ id: string; filename: string; content_hash: string; created_at: string }>(
    db,
    "SELECT id, filename, content_hash, created_at FROM document_uploads WHERE id = ? AND error IS NULL",
    uploadId,
  );
  const parsed = get<{ parser_version: number }>(
    db,
    "SELECT parser_version FROM documents WHERE id = ?",
    uploadId,
  );
  if (!upload || (parsed && parsed.parser_version >= PARSER_VERSION)) return null;
  return { ...upload, reparse: Boolean(parsed) };
}

/**
 * Save a parse result in one transaction, like the server's PDF workflow.
 *
 * A book parsed by an older parser version gets its text replaced in place:
 * its row stays, and so do the bookmarks and highlights hanging off it.
 */
export function saveParsed(db: Db, uploadId: string, result: ParsedUpload): ProcessResult {
  const upload = uploadToParse(db, uploadId);
  if (!upload) return { status: "skipped" };
  const { pageCount, blocks, figures, thumbnail } = result;

  let figureCount = 0;
  const saved = transaction(db, () => {
    // Deleted while it was parsing: drop the result.
    if (!get(db, "SELECT 1 FROM document_uploads WHERE id = ?", uploadId)) return false;
    const now = nowIso();
    const before = upload.reparse ? readTextIndex(db, uploadId) : null;
    // Keep the old thumbnail unless there's a new one to replace it.
    const stale = ["document_blocks", "document_figures"];
    if (thumbnail) stale.push("document_thumbnails");
    for (const table of stale) {
      run(db, `DELETE FROM ${table} WHERE document_id = ?`, uploadId);
    }
    run(
      db,
      `INSERT INTO documents (id, filename, page_count, content_hash, parser_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET page_count = excluded.page_count,
         parser_version = excluded.parser_version, updated_at = excluded.updated_at`,
      upload.id,
      upload.filename,
      pageCount,
      upload.content_hash,
      PARSER_VERSION,
      upload.created_at,
      now,
    );
    const insertBlock = db.prepare(
      `INSERT INTO document_blocks (document_id, seq, kind, level, text, marks, page_start, page_end, words)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertFigure = db.prepare(
      "INSERT INTO document_figures (document_id, seq, width, height, png) VALUES (?, ?, ?, ?, ?)",
    );
    for (const block of blocks) {
      insertBlock.run(
        upload.id,
        block.seq,
        block.kind,
        block.level ?? null,
        block.text,
        block.marks?.length ? JSON.stringify(block.marks) : null,
        block.pageStart,
        block.pageEnd,
        countWords(block.text),
      );
      if (!block.figure) continue;
      const png = figures[`${block.figure.page}:${block.figure.index}`];
      if (!png) continue;
      insertFigure.run(
        upload.id,
        block.seq,
        block.figure.width,
        block.figure.height,
        base64ToBytes(png),
      );
      figureCount++;
    }
    if (thumbnail) {
      run(
        db,
        "INSERT INTO document_thumbnails (document_id, width, height, jpeg) VALUES (?, ?, ?, ?)",
        upload.id,
        thumbnail.width,
        thumbnail.height,
        thumbnail.jpeg,
      );
    }
    if (before) remapPositions(db, uploadId, before, now);
    run(db, "UPDATE document_uploads SET updated_at = ? WHERE id = ?", now, upload.id);
    return true;
  });
  if (!saved) return { status: "skipped" };
  return { status: "completed", pageCount, blockCount: blocks.length, figureCount };
}

/**
 * Record a reader-facing failure (the library shows it on the item). A book
 * that was only being parsed again keeps its current text instead, marked up
 * to date so it opens and isn't retried on every start.
 */
export function markFailed(db: Db, uploadId: string, error: string) {
  run(db, "UPDATE documents SET parser_version = ? WHERE id = ?", PARSER_VERSION, uploadId);
  run(
    db,
    "UPDATE document_uploads SET error = ?, updated_at = ? WHERE id = ? AND id NOT IN (SELECT id FROM documents)",
    error,
    nowIso(),
    uploadId,
  );
}

/**
 * Uploads still waiting to be parsed (oldest first), e.g. after the app quit
 * mid-parse, then books parsed by an older version of the parser.
 */
export function pendingUploads(db: Db): string[] {
  return (
    db
      .prepare(
        `SELECT u.id FROM document_uploads u
         LEFT JOIN documents d ON d.id = u.id
         WHERE u.error IS NULL AND (d.id IS NULL OR d.parser_version < ?)
         ORDER BY d.id IS NOT NULL, u.created_at`,
      )
      .all(PARSER_VERSION) as Array<{ id: string }>
  ).map((row) => row.id);
}
