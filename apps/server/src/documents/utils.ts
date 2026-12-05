import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import {
  documentBlocks,
  documents,
  documentThumbnails,
  documentUploads,
  highlights,
  readingProgress,
  readingSessions,
} from "#db/schema";
import type { AuthEnv } from "../auth/middleware.ts";

/** The document if it exists and belongs to the user, else undefined. */
export async function findOwnedDocument(documentId: string, userId: string) {
  const [doc] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);
  return doc;
}

/** For routers mounted at `/api/documents/:id/…`: 404 unless `:id` is the user's document. */
export const requireOwnedDocument: MiddlewareHandler<AuthEnv> = async function requireOwnedDocument(
  c,
  next,
) {
  const id = c.req.param("id");
  if (!id || !z.uuid().safeParse(id).success) return c.json({ error: "Not found" }, 404);
  const doc = await findOwnedDocument(id, c.var.user.id);
  if (!doc) return c.json({ error: "Not found" }, 404);
  return next();
};

/** Words in a text column, split on whitespace (empty text, such as a figure, counts 0). */
export function wordCountSql(text: AnyPgColumn | SQL): SQL<number> {
  return sql<number>`coalesce(array_length(regexp_split_to_array(nullif(btrim(${text}), ''), '\\s+'), 1), 0)`;
}

/**
 * Only real PDFs: a ".pdf" name, a PDF content type when the browser sent
 * one, and the "%PDF-" signature (allowed anywhere in the first 1 KB, as
 * readers accept junk before it).
 */
export function isPdfUpload(name: string, type: string, bytes: Uint8Array): boolean {
  if (!/\.pdf$/i.test(name)) return false;
  if (type && type !== "application/pdf") return false;
  return Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-");
}

/** A readable title from an upload's filename: `deep_work-notes.pdf` → `deep work notes`. */
export function documentTitle(filename: string): string {
  const title = filename
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return title || filename;
}

/** Share of the words a document still has left at which it counts as finished. */
const FINISHED_WORDS_LEFT = 0.02;

/**
 * Every upload of the user, newest first, with its parsed document (if done),
 * reading position, and the counts the library, dashboard and stats need.
 */
export async function libraryRows(userId: string) {
  const rows = await db
    .select({
      id: documentUploads.id,
      filename: documentUploads.filename,
      createdAt: documentUploads.createdAt,
      error: documentUploads.error,
      pageCount: documents.pageCount,
      coverColor: documents.coverColor,
      progressSeq: readingProgress.seq,
      progressOffset: readingProgress.offset,
      blockCount: sql<number>`(
        select count(*) from ${documentBlocks}
        where ${documentBlocks.documentId} = ${documents.id})`.mapWith(Number),
      wordCount: sql<number>`(
        select coalesce(sum(${wordCountSql(documentBlocks.text)}), 0) from ${documentBlocks}
        where ${documentBlocks.documentId} = ${documents.id})`.mapWith(Number),
      wordsBefore: sql<number>`(
        select coalesce(sum(${wordCountSql(documentBlocks.text)}), 0) from ${documentBlocks}
        where ${documentBlocks.documentId} = ${documents.id}
          and ${documentBlocks.seq} < ${readingProgress.seq})`.mapWith(Number),
      currentBlock: sql<string | null>`(
        select ${documentBlocks.text} from ${documentBlocks}
        where ${documentBlocks.documentId} = ${documents.id}
          and ${documentBlocks.seq} = ${readingProgress.seq})`,
      page: sql<number | null>`(
        select ${documentBlocks.pageStart} from ${documentBlocks}
        where ${documentBlocks.documentId} = ${documents.id}
          and ${documentBlocks.seq} = ${readingProgress.seq})`,
      sectionSeq: sectionField<number>(documentBlocks.seq),
      sectionTitle: sectionField<string>(documentBlocks.text),
      sectionLevel: sectionField<number>(documentBlocks.level),
      hasThumbnail: sql<boolean>`exists(
        select 1 from ${documentThumbnails}
        where ${documentThumbnails.documentId} = ${documents.id})`.mapWith(Boolean),
      highlightCount: sql<number>`(
        select count(*) from ${highlights}
        where ${highlights.documentId} = ${documents.id} and ${highlights.userId} = ${userId})`.mapWith(
        Number,
      ),
      lastReadAt: sql<Date | null>`greatest(${readingProgress.updatedAt}, (
        select max(${readingSessions.lastActiveAt}) from ${readingSessions}
        where ${readingSessions.documentId} = ${documents.id}
          and ${readingSessions.userId} = ${userId}))`.mapWith(readingSessions.lastActiveAt),
    })
    .from(documentUploads)
    .leftJoin(documents, eq(documents.id, documentUploads.id))
    .leftJoin(
      readingProgress,
      and(eq(readingProgress.documentId, documents.id), eq(readingProgress.userId, userId)),
    )
    .where(eq(documentUploads.userId, userId))
    .orderBy(desc(documentUploads.createdAt));

  return rows.map(({ wordsBefore, currentBlock, progressOffset, ...row }) => {
    const started = row.progressSeq !== null;
    // Words read so far: whole blocks before the position, plus the share of
    // the current block up to the character offset.
    const currentWords = currentBlock ? countWords(currentBlock) : 0;
    const share = currentBlock ? Math.min(1, (progressOffset ?? 0) / currentBlock.length) : 0;
    const wordsRead = started ? wordsBefore + Math.round(currentWords * share) : 0;
    const wordsLeft = Math.max(0, row.wordCount - wordsRead);
    const progress =
      started && row.blockCount ? Math.min(1, (row.progressSeq! + 1) / row.blockCount) : 0;
    return {
      ...row,
      title: documentTitle(row.filename),
      status:
        row.pageCount !== null
          ? ("completed" as const)
          : row.error
            ? ("failed" as const)
            : ("processing" as const),
      progress,
      wordsLeft,
      finished:
        started &&
        row.blockCount > 0 &&
        (progress === 1 || wordsLeft <= Math.floor(row.wordCount * FINISHED_WORDS_LEFT)),
      section:
        row.sectionSeq !== null && row.sectionTitle !== null
          ? { seq: row.sectionSeq, text: row.sectionTitle, level: row.sectionLevel }
          : null,
    };
  });
}

/** One column of the nearest heading at or before the reading position. */
function sectionField<T>(column: AnyPgColumn) {
  return sql<T | null>`(
    select ${column} from ${documentBlocks}
    where ${documentBlocks.documentId} = ${documents.id}
      and ${documentBlocks.kind} = 'heading'
      and ${documentBlocks.seq} <= ${readingProgress.seq}
    order by ${documentBlocks.seq} desc limit 1)`;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export type LibraryRow = Awaited<ReturnType<typeof libraryRows>>[number];
