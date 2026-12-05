import { zValidator } from "@hono/zod-validator";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getRun } from "workflow/api";
import { z } from "zod";
import { db } from "#db/client";
import {
  documentBlocks,
  documentFigures,
  documentThumbnails,
  documentPages,
  documents,
  documentUploads,
} from "#db/schema";
import { requireAuth, type AuthEnv } from "../auth/middleware.ts";
import { annotationsRouter } from "./annotations/router.ts";
import { sessionsRouter } from "./sessions/router.ts";
import { minutesFor, personalWordsPerMinute } from "./sessions/utils.ts";
import { findOwnedDocument, libraryRows } from "./utils.ts";

const MIB = 1024 * 1024;
const MAX_PDF_SIZE_MIB = 25;
const MAX_PDF_SIZE = MAX_PDF_SIZE_MIB * MIB;
const MAX_UPLOAD_BODY_SIZE = MAX_PDF_SIZE + MIB;
const PDF_SIZE_ERROR = `PDF uploads must be ${MAX_PDF_SIZE_MIB} MiB or smaller`;

export const documentsRouter = new Hono<AuthEnv>()
  .use(requireAuth)
  .route("/:id/annotations", annotationsRouter)
  .route("/:id/sessions", sessionsRouter)
  .get("/", async function listLibrary(c) {
    const userId = c.var.user.id;
    const [rows, wpm] = await Promise.all([libraryRows(userId), personalWordsPerMinute(userId)]);

    return c.json({
      items: rows.map((row) => ({
        id: row.id,
        filename: row.filename,
        title: row.title,
        createdAt: row.createdAt,
        status: row.status,
        error: row.error,
        pageCount: row.pageCount,
        progress: row.progress,
        page: row.page,
        sectionTitle: row.section?.text ?? null,
        lastReadAt: row.lastReadAt,
        highlightCount: row.highlightCount,
        wordCount: row.wordCount,
        wordsLeft: row.wordsLeft,
        minutesLeft: minutesFor(row.wordsLeft, wpm),
        finished: row.finished,
        hasThumbnail: row.hasThumbnail,
        coverColor: row.coverColor,
      })),
    });
  })
  .post(
    "/",
    bodyLimit({
      maxSize: MAX_UPLOAD_BODY_SIZE,
      onError: (c) => c.json({ error: PDF_SIZE_ERROR }, 413),
    }),
    async function uploadDocument(c) {
      const body = await c.req.parseBody();
      const file = body["file"];

      if (!(file instanceof File)) {
        return c.json({ error: "Expected multipart field `file`" }, 400);
      }

      if (file.size > MAX_PDF_SIZE) {
        return c.json({ error: PDF_SIZE_ERROR }, 413);
      }

      if (
        file.type &&
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")
      ) {
        return c.json({ error: "Only PDF uploads are supported" }, 400);
      }

      const [upload] = await db
        .insert(documentUploads)
        .values({
          userId: c.var.user.id,
          filename: file.name || "upload.pdf",
          pdf: Buffer.from(await file.arrayBuffer()),
        })
        .returning({ id: documentUploads.id });

      if (!upload) return c.json({ error: "Couldn’t queue the PDF" }, 500);

      return c.json({ id: upload.id }, 202, { Location: `/api/documents/${upload.id}/status` });
    },
  )
  .get(
    "/:id/status",
    zValidator("param", z.object({ id: z.uuid() })),
    async function getUploadStatus(c) {
      const { id } = c.req.valid("param");
      const userId = c.var.user.id;
      c.header("Cache-Control", "no-store");

      const doc = await findOwnedDocument(id, userId);
      if (doc) {
        const pages = await db
          .select({ payload: documentPages.payload })
          .from(documentPages)
          .where(eq(documentPages.documentId, id))
          .orderBy(asc(documentPages.pageNumber));

        return c.json({
          status: "completed",
          document: {
            ...doc,
            pages: pages.map(({ payload: page }) => ({
              pageNumber: page.pageNumber,
              width: page.width,
              height: page.height,
              rotation: page.rotation,
              runCount: page.runs.length,
              wordCount: page.words.length,
              lineCount: page.lines.length,
              lines: page.lines.map((line) => line.text),
            })),
          },
        });
      }

      const [upload] = await db
        .select({
          filename: documentUploads.filename,
          workflowRunId: documentUploads.workflowRunId,
          error: documentUploads.error,
        })
        .from(documentUploads)
        .where(and(eq(documentUploads.id, id), eq(documentUploads.userId, userId)))
        .limit(1);

      if (!upload) return c.json({ error: "Not found" }, 404);
      if (upload.error) return c.json({ status: "failed", error: upload.error });
      if (!upload.workflowRunId) return c.json({ status: "queued", filename: upload.filename });

      const status = await getRun(upload.workflowRunId).status;
      if (status === "failed" || status === "cancelled") {
        return c.json({ status: "failed", error: "Couldn’t process this PDF." });
      }

      return c.json({
        status: status === "pending" ? "queued" : "processing",
        filename: upload.filename,
      });
    },
  )
  .get(
    "/:id/content",
    zValidator("param", z.object({ id: z.uuid() })),
    async function getDocumentContent(c) {
      const { id } = c.req.valid("param");
      const doc = await findOwnedDocument(id, c.var.user.id);
      if (!doc) return c.json({ error: "Not found" }, 404);

      const blocks = await db
        .select({
          seq: documentBlocks.seq,
          kind: documentBlocks.kind,
          level: documentBlocks.level,
          text: documentBlocks.text,
          marks: documentBlocks.marks,
          pageStart: documentBlocks.pageStart,
          pageEnd: documentBlocks.pageEnd,
          figureWidth: documentFigures.width,
          figureHeight: documentFigures.height,
        })
        .from(documentBlocks)
        .leftJoin(
          documentFigures,
          and(
            eq(documentFigures.documentId, documentBlocks.documentId),
            eq(documentFigures.seq, documentBlocks.seq),
          ),
        )
        .where(eq(documentBlocks.documentId, id))
        .orderBy(asc(documentBlocks.seq));

      // Always revalidate: a deleted document must stop loading at once.
      c.header("Cache-Control", "private, no-cache");
      return c.json({
        id: doc.id,
        filename: doc.filename,
        pageCount: doc.pageCount,
        blocks: blocks.map(({ figureWidth, figureHeight, marks, ...block }) => ({
          ...block,
          marks: marks ?? [],
          figure:
            figureWidth !== null && figureHeight !== null
              ? { width: figureWidth, height: figureHeight }
              : null,
        })),
      });
    },
  )
  .get(
    "/:id/figures/:seq",
    zValidator("param", z.object({ id: z.uuid(), seq: z.coerce.number().int().min(0) })),
    async function getFigure(c) {
      const { id, seq } = c.req.valid("param");
      const doc = await findOwnedDocument(id, c.var.user.id);
      if (!doc) return c.json({ error: "Not found" }, 404);

      const [figure] = await db
        .select({ png: documentFigures.png })
        .from(documentFigures)
        .where(and(eq(documentFigures.documentId, id), eq(documentFigures.seq, seq)))
        .limit(1);
      if (!figure) return c.json({ error: "Not found" }, 404);

      return c.body(new Uint8Array(figure.png), 200, {
        "Content-Type": "image/png",
        // Figures never change; only the owner can fetch them.
        "Cache-Control": "private, max-age=31536000, immutable",
      });
    },
  )
  .patch(
    "/:id",
    zValidator("param", z.object({ id: z.uuid() })),
    zValidator(
      "json",
      z.object({
        // "#rrggbb", or null to go back to the automatic cover.
        coverColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .transform((v) => v.toLowerCase())
          .nullable(),
      }),
    ),
    async function updateDocument(c) {
      const { id } = c.req.valid("param");
      const { coverColor } = c.req.valid("json");
      const doc = await findOwnedDocument(id, c.var.user.id);
      if (!doc) return c.json({ error: "Not found" }, 404);
      await db.update(documents).set({ coverColor }).where(eq(documents.id, id));
      return c.json({ id, coverColor });
    },
  )
  .get(
    "/:id/thumbnail",
    zValidator("param", z.object({ id: z.uuid() })),
    async function getThumbnail(c) {
      const { id } = c.req.valid("param");
      const doc = await findOwnedDocument(id, c.var.user.id);
      if (!doc) return c.json({ error: "Not found" }, 404);

      const [thumb] = await db
        .select({ jpeg: documentThumbnails.jpeg })
        .from(documentThumbnails)
        .where(eq(documentThumbnails.documentId, id))
        .limit(1);
      if (!thumb) return c.json({ error: "Not found" }, 404);

      return c.body(new Uint8Array(thumb.jpeg), 200, {
        "Content-Type": "image/jpeg",
        // A document's first page never changes; only the owner can fetch it.
        "Cache-Control": "private, max-age=31536000, immutable",
      });
    },
  )
  .delete(
    "/:id",
    zValidator("param", z.object({ id: z.uuid() })),
    async function deleteDocument(c) {
      const { id } = c.req.valid("param");
      // Deleting the upload also removes the document; everything else
      // (pages, blocks, bookmarks, highlights, progress) cascades from it.
      const deleted = await db.transaction(async (tx) => {
        await tx
          .delete(documents)
          .where(and(eq(documents.id, id), eq(documents.userId, c.var.user.id)));
        return tx
          .delete(documentUploads)
          .where(and(eq(documentUploads.id, id), eq(documentUploads.userId, c.var.user.id)))
          .returning({ id: documentUploads.id });
      });
      if (deleted.length === 0) return c.json({ error: "Not found" }, 404);
      return c.body(null, 204);
    },
  )
  .get("/:id", zValidator("param", z.object({ id: z.uuid() })), async function getDocument(c) {
    const { id } = c.req.valid("param");
    const doc = await findOwnedDocument(id, c.var.user.id);
    if (!doc) return c.json({ error: "Not found" }, 404);

    const pages = await db
      .select()
      .from(documentPages)
      .where(eq(documentPages.documentId, id))
      .orderBy(asc(documentPages.pageNumber));

    return c.json({
      id: doc.id,
      filename: doc.filename,
      pageCount: doc.pageCount,
      createdAt: doc.createdAt,
      pages: pages.map((page) => page.payload),
    });
  })
  .get(
    "/:id/pages/:n",
    zValidator("param", z.object({ id: z.uuid(), n: z.coerce.number().int().min(1) })),
    async function getDocumentPage(c) {
      const { id, n } = c.req.valid("param");
      const doc = await findOwnedDocument(id, c.var.user.id);
      if (!doc) return c.json({ error: "Not found" }, 404);

      const [page] = await db
        .select({ payload: documentPages.payload })
        .from(documentPages)
        .where(and(eq(documentPages.documentId, id), eq(documentPages.pageNumber, n)))
        .limit(1);
      if (!page) return c.json({ error: "Page not found" }, 404);

      return c.json(page.payload);
    },
  );
