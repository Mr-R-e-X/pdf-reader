import { zValidator } from "@hono/zod-validator";
import { and, asc, between, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import { documentBlocks } from "#db/schema";
import type { AuthEnv } from "../../auth/middleware.ts";
import { findOwnedDocument } from "../utils.ts";
import { bookmarks, HIGHLIGHT_COLORS, highlights, readingProgress } from "./schema.ts";

/** Mounted at `/api/documents/:id/annotations` behind `requireAuth`. */
export const annotationsRouter = new Hono<AuthEnv>()
  .use("*", async function requireOwnedDocument(c, next) {
    const id = c.req.param("id");
    if (!id || !z.uuid().safeParse(id).success) return c.json({ error: "Not found" }, 404);
    const doc = await findOwnedDocument(id, c.var.user.id);
    if (!doc) return c.json({ error: "Not found" }, 404);
    return next();
  })
  .get("/", async function listAnnotations(c) {
    const documentId = c.req.param("id")!;
    const userId = c.var.user.id;
    const owned = and(eq(bookmarks.documentId, documentId), eq(bookmarks.userId, userId));

    const [bookmarkRows, highlightRows, [progress]] = await Promise.all([
      db.select().from(bookmarks).where(owned).orderBy(asc(bookmarks.seq)),
      db
        .select()
        .from(highlights)
        .where(and(eq(highlights.documentId, documentId), eq(highlights.userId, userId)))
        .orderBy(asc(highlights.startSeq), asc(highlights.startOffset)),
      db
        .select({ seq: readingProgress.seq, offset: readingProgress.offset })
        .from(readingProgress)
        .where(and(eq(readingProgress.documentId, documentId), eq(readingProgress.userId, userId)))
        .limit(1),
    ]);

    return c.json({
      bookmarks: bookmarkRows.map(({ id, seq, label, createdAt }) => ({
        id,
        seq,
        label,
        createdAt,
      })),
      highlights: highlightRows.map(({ userId: _u, documentId: _d, ...h }) => h),
      progress: progress ?? null,
    });
  })
  .post(
    "/bookmarks",
    zValidator(
      "json",
      z.object({
        seq: z.number().int().min(0),
        label: z.string().trim().max(200).optional(),
      }),
    ),
    async function createBookmark(c) {
      const documentId = c.req.param("id")!;
      const { seq, label } = c.req.valid("json");
      if (!(await blockExists(documentId, seq))) return c.json({ error: "Unknown position" }, 400);

      const [bookmark] = await db
        .insert(bookmarks)
        .values({ userId: c.var.user.id, documentId, seq, label: label || null })
        .onConflictDoUpdate({
          target: [bookmarks.userId, bookmarks.documentId, bookmarks.seq],
          set: { label: label || null },
        })
        .returning({
          id: bookmarks.id,
          seq: bookmarks.seq,
          label: bookmarks.label,
          createdAt: bookmarks.createdAt,
        });
      return c.json(bookmark, 201);
    },
  )
  .delete(
    "/bookmarks/:bookmarkId",
    zValidator("param", z.object({ id: z.uuid(), bookmarkId: z.uuid() })),
    async function deleteBookmark(c) {
      const { id, bookmarkId } = c.req.valid("param");
      const deleted = await db
        .delete(bookmarks)
        .where(
          and(
            eq(bookmarks.id, bookmarkId),
            eq(bookmarks.documentId, id),
            eq(bookmarks.userId, c.var.user.id),
          ),
        )
        .returning({ id: bookmarks.id });
      if (deleted.length === 0) return c.json({ error: "Not found" }, 404);
      return c.body(null, 204);
    },
  )
  .post(
    "/highlights",
    zValidator(
      "json",
      z.object({
        startSeq: z.number().int().min(0),
        startOffset: z.number().int().min(0),
        endSeq: z.number().int().min(0),
        endOffset: z.number().int().min(0),
        color: z.enum(HIGHLIGHT_COLORS),
        note: z.string().trim().max(5_000).optional(),
      }),
    ),
    async function createHighlight(c) {
      const documentId = c.req.param("id")!;
      const range = c.req.valid("json");
      const quote = await quoteFor(documentId, range);
      if (quote === null) return c.json({ error: "Invalid highlight range" }, 400);

      const [highlight] = await db
        .insert(highlights)
        .values({
          userId: c.var.user.id,
          documentId,
          startSeq: range.startSeq,
          startOffset: range.startOffset,
          endSeq: range.endSeq,
          endOffset: range.endOffset,
          quote,
          color: range.color,
          note: range.note || null,
        })
        .returning();
      const { userId: _u, documentId: _d, ...rest } = highlight!;
      return c.json(rest, 201);
    },
  )
  .patch(
    "/highlights/:highlightId",
    zValidator("param", z.object({ id: z.uuid(), highlightId: z.uuid() })),
    zValidator(
      "json",
      z.object({
        color: z.enum(HIGHLIGHT_COLORS).optional(),
        note: z.string().trim().max(5_000).nullable().optional(),
      }),
    ),
    async function updateHighlight(c) {
      const { id, highlightId } = c.req.valid("param");
      const { color, note } = c.req.valid("json");
      const [highlight] = await db
        .update(highlights)
        .set({
          ...(color ? { color } : {}),
          ...(note !== undefined ? { note: note || null } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(highlights.id, highlightId),
            eq(highlights.documentId, id),
            eq(highlights.userId, c.var.user.id),
          ),
        )
        .returning();
      if (!highlight) return c.json({ error: "Not found" }, 404);
      const { userId: _u, documentId: _d, ...rest } = highlight;
      return c.json(rest);
    },
  )
  .delete(
    "/highlights/:highlightId",
    zValidator("param", z.object({ id: z.uuid(), highlightId: z.uuid() })),
    async function deleteHighlight(c) {
      const { id, highlightId } = c.req.valid("param");
      const deleted = await db
        .delete(highlights)
        .where(
          and(
            eq(highlights.id, highlightId),
            eq(highlights.documentId, id),
            eq(highlights.userId, c.var.user.id),
          ),
        )
        .returning({ id: highlights.id });
      if (deleted.length === 0) return c.json({ error: "Not found" }, 404);
      return c.body(null, 204);
    },
  )
  .put(
    "/progress",
    zValidator(
      "json",
      z.object({ seq: z.number().int().min(0), offset: z.number().int().min(0).default(0) }),
    ),
    async function saveProgress(c) {
      const documentId = c.req.param("id")!;
      const { seq, offset } = c.req.valid("json");
      if (!(await blockExists(documentId, seq))) return c.json({ error: "Unknown position" }, 400);

      await db
        .insert(readingProgress)
        .values({ userId: c.var.user.id, documentId, seq, offset })
        .onConflictDoUpdate({
          target: [readingProgress.userId, readingProgress.documentId],
          set: { seq, offset, updatedAt: new Date() },
        });
      return c.body(null, 204);
    },
  );

async function blockExists(documentId: string, seq: number): Promise<boolean> {
  const [row] = await db
    .select({ seq: documentBlocks.seq })
    .from(documentBlocks)
    .where(and(eq(documentBlocks.documentId, documentId), eq(documentBlocks.seq, seq)))
    .limit(1);
  return Boolean(row);
}

const MAX_HIGHLIGHT_BLOCKS = 200;

/**
 * The text covered by a highlight range, or null if the range is invalid
 * (reversed, empty, out of bounds, or unreasonably long). Computed here so
 * the stored quote always matches the document.
 */
async function quoteFor(
  documentId: string,
  r: { startSeq: number; startOffset: number; endSeq: number; endOffset: number },
): Promise<string | null> {
  if (r.endSeq < r.startSeq || r.endSeq - r.startSeq > MAX_HIGHLIGHT_BLOCKS) return null;
  if (r.endSeq === r.startSeq && r.endOffset <= r.startOffset) return null;

  const rows = await db
    .select({ seq: documentBlocks.seq, text: documentBlocks.text })
    .from(documentBlocks)
    .where(
      and(
        eq(documentBlocks.documentId, documentId),
        between(documentBlocks.seq, r.startSeq, r.endSeq),
      ),
    )
    .orderBy(asc(documentBlocks.seq));
  if (rows.length !== r.endSeq - r.startSeq + 1) return null;

  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (r.startOffset > first.text.length || r.endOffset > last.text.length) return null;

  return rows
    .map((row) => {
      const from = row.seq === r.startSeq ? r.startOffset : 0;
      const to = row.seq === r.endSeq ? r.endOffset : row.text.length;
      return row.text.slice(from, to);
    })
    .join("\n");
}
