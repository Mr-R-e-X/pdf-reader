import { zValidator } from "@hono/zod-validator";
import { desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import { documentBlocks, documents, highlights } from "#db/schema";
import { requireAuth, type AuthEnv } from "../auth/middleware.ts";
import { documentTitle } from "../documents/utils.ts";

/** Mounted at `/api/highlights`: the user's highlights across all documents. */
export const highlightsRouter = new Hono<AuthEnv>()
  .use(requireAuth)
  .get(
    "/",
    zValidator("query", z.object({ limit: z.coerce.number().int().min(1).max(5_000).optional() })),
    async function listAllHighlights(c) {
      const { limit } = c.req.valid("query");
      const query = db
        .select({
          id: highlights.id,
          startSeq: highlights.startSeq,
          startOffset: highlights.startOffset,
          endSeq: highlights.endSeq,
          endOffset: highlights.endOffset,
          quote: highlights.quote,
          color: highlights.color,
          note: highlights.note,
          createdAt: highlights.createdAt,
          updatedAt: highlights.updatedAt,
          documentId: documents.id,
          filename: documents.filename,
          sectionSeq: sectionField<number>(documentBlocks.seq),
          sectionText: sectionField<string>(documentBlocks.text),
        })
        .from(highlights)
        .innerJoin(documents, eq(documents.id, highlights.documentId))
        .where(eq(highlights.userId, c.var.user.id))
        .orderBy(desc(highlights.createdAt), desc(highlights.id));
      const rows = await (limit ? query.limit(limit) : query);

      return c.json({
        highlights: rows.map(({ documentId, filename, sectionSeq, sectionText, ...h }) => ({
          ...h,
          document: { id: documentId, title: documentTitle(filename) },
          section:
            sectionSeq !== null && sectionText !== null
              ? { seq: sectionSeq, text: sectionText }
              : null,
        })),
      });
    },
  );

/** One column of the nearest heading at or before the highlight's start. */
function sectionField<T>(column: typeof documentBlocks.seq | typeof documentBlocks.text) {
  return sql<T | null>`(
    select ${column} from ${documentBlocks}
    where ${documentBlocks.documentId} = ${highlights.documentId}
      and ${documentBlocks.kind} = 'heading'
      and ${documentBlocks.seq} <= ${highlights.startSeq}
    order by ${documentBlocks.seq} desc limit 1)`;
}
