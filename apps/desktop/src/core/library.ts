import {
  documentTitle,
  MIN_WPM_SESSION_SECONDS,
  readingState,
  WPM_WINDOW_DAYS,
  wordsPerMinuteFrom,
} from "@pdf-reader/shared";
import { all, get, PARSER_VERSION, type Db } from "./db.ts";

type RawLibraryRow = {
  id: string;
  filename: string;
  createdAt: string;
  error: string | null;
  pageCount: number | null;
  parserVersion: number | null;
  coverColor: string | null;
  folderId: string | null;
  isPrivate: number;
  progressSeq: number | null;
  progressOffset: number | null;
  progressUpdatedAt: string | null;
  blockCount: number;
  wordCount: number;
  wordsBefore: number;
  currentBlock: string | null;
  page: number | null;
  sectionSeq: number | null;
  sectionTitle: string | null;
  sectionLevel: number | null;
  hasThumbnail: number;
  highlightCount: number;
  lastSessionAt: string | null;
};

/** The nearest heading at or before the reading position. */
const SECTION = (column: string) => `(
  SELECT b.${column} FROM document_blocks b
  WHERE b.document_id = d.id AND b.kind = 'heading' AND b.seq <= p.seq
  ORDER BY b.seq DESC LIMIT 1)`;

/**
 * Every upload, newest first, with its parsed document (if done), reading
 * position, and the counts the library, dashboard and stats need. Mirrors
 * the server's `libraryRows`.
 */
export function libraryRows(db: Db) {
  const rows = all<RawLibraryRow>(
    db,
    `SELECT
       u.id, u.filename, u.created_at AS createdAt, u.error, u.folder_id AS folderId, u.is_private AS isPrivate,
       d.page_count AS pageCount, d.parser_version AS parserVersion, d.cover_color AS coverColor,
       p.seq AS progressSeq, p."offset" AS progressOffset, p.updated_at AS progressUpdatedAt,
       (SELECT count(*) FROM document_blocks b WHERE b.document_id = d.id) AS blockCount,
       (SELECT coalesce(sum(b.words), 0) FROM document_blocks b WHERE b.document_id = d.id) AS wordCount,
       (SELECT coalesce(sum(b.words), 0) FROM document_blocks b
         WHERE b.document_id = d.id AND b.seq < p.seq) AS wordsBefore,
       (SELECT b.text FROM document_blocks b WHERE b.document_id = d.id AND b.seq = p.seq) AS currentBlock,
       (SELECT b.page_start FROM document_blocks b WHERE b.document_id = d.id AND b.seq = p.seq) AS page,
       ${SECTION("seq")} AS sectionSeq,
       ${SECTION("text")} AS sectionTitle,
       ${SECTION("level")} AS sectionLevel,
       EXISTS (SELECT 1 FROM document_thumbnails t WHERE t.document_id = d.id) AS hasThumbnail,
       (SELECT count(*) FROM highlights h WHERE h.document_id = d.id) AS highlightCount,
       (SELECT max(s.last_active_at) FROM reading_sessions s WHERE s.document_id = d.id) AS lastSessionAt
     FROM document_uploads u
     LEFT JOIN documents d ON d.id = u.id
     LEFT JOIN reading_progress p ON p.document_id = d.id
     ORDER BY u.created_at DESC`,
  );

  return rows.map((row) => {
    const state = readingState({
      blockCount: row.blockCount,
      wordCount: row.wordCount,
      wordsBefore: row.wordsBefore,
      currentBlock: row.currentBlock,
      position:
        row.progressSeq !== null ? { seq: row.progressSeq, offset: row.progressOffset ?? 0 } : null,
    });
    return {
      id: row.id,
      filename: row.filename,
      createdAt: row.createdAt,
      error: row.error,
      pageCount: row.pageCount,
      coverColor: row.coverColor,
      folderId: row.folderId,
      isPrivate: Boolean(row.isPrivate),
      blockCount: row.blockCount,
      wordCount: row.wordCount,
      page: row.page,
      hasThumbnail: Boolean(row.hasThumbnail),
      highlightCount: row.highlightCount,
      // ISO timestamps in UTC compare as strings.
      lastReadAt: latest(row.progressUpdatedAt, row.lastSessionAt),
      title: documentTitle(row.filename),
      status:
        row.pageCount !== null
          ? // Waiting to be parsed again by a newer parser: positions are about to move.
            (row.parserVersion ?? 0) < PARSER_VERSION
            ? ("processing" as const)
            : ("completed" as const)
          : row.error
            ? ("failed" as const)
            : ("processing" as const),
      ...state,
      section:
        row.sectionSeq !== null && row.sectionTitle !== null
          ? { seq: row.sectionSeq, text: row.sectionTitle, level: row.sectionLevel }
          : null,
    };
  });
}

export type LibraryRow = ReturnType<typeof libraryRows>[number];

function latest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

/** Reading speed over the last 30 days, in words per minute. */
export function personalWordsPerMinute(db: Db): number {
  const since = new Date(Date.now() - WPM_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const row = get<{ words: number; seconds: number }>(
    db,
    `SELECT coalesce(sum(words_read), 0) AS words, coalesce(sum(active_seconds), 0) AS seconds
     FROM reading_sessions WHERE started_at >= ? AND active_seconds >= ?`,
    since,
    MIN_WPM_SESSION_SECONDS,
  );
  return wordsPerMinuteFrom(row ?? { words: 0, seconds: 0 });
}

/** Words from the reading position up to the next heading (or the end). */
export function wordsLeftInSection(db: Db, documentId: string): number {
  const progress = get<{ seq: number; offset: number }>(
    db,
    `SELECT seq, "offset" FROM reading_progress WHERE document_id = ?`,
    documentId,
  );
  if (!progress) return 0;
  const blocks = all<{ seq: number; words: number; chars: number }>(
    db,
    `SELECT seq, words, length(text) AS chars FROM document_blocks
     WHERE document_id = ?1 AND seq >= ?2
       AND seq < coalesce((SELECT min(seq) FROM document_blocks
         WHERE document_id = ?1 AND kind = 'heading' AND seq > ?2), 2147483647)
     ORDER BY seq`,
    documentId,
    progress.seq,
  );
  let words = 0;
  for (const block of blocks) {
    words +=
      block.seq === progress.seq
        ? Math.round(block.words * (1 - Math.min(1, progress.offset / Math.max(block.chars, 1))))
        : block.words;
  }
  return words;
}
