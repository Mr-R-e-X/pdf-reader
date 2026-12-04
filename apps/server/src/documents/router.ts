import { zValidator } from "@hono/zod-validator";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getRun } from "workflow/api";
import { z } from "zod";
import { db } from "#db/client";
import { documentPages, documents, documentUploads } from "#db/schema";

const MIB = 1024 * 1024;
const MAX_PDF_SIZE_MIB = 25;
const MAX_PDF_SIZE = MAX_PDF_SIZE_MIB * MIB;
const MAX_UPLOAD_BODY_SIZE = MAX_PDF_SIZE + MIB;
const PDF_SIZE_ERROR = `PDF uploads must be ${MAX_PDF_SIZE_MIB} MiB or smaller`;

export const documentsRouter = new Hono()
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
      c.header("Cache-Control", "no-store");

      const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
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
        .where(eq(documentUploads.id, id))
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
  .get("/:id", async function getDocument(c) {
    const id = c.req.param("id");
    const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (!doc) {
      return c.json({ error: "Not found" }, 404);
    }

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
  .get("/:id/pages/:n", async function getDocumentPage(c) {
    const id = c.req.param("id");
    const n = Number(c.req.param("n"));
    if (!Number.isFinite(n) || n < 1) {
      return c.json({ error: "Invalid page number" }, 400);
    }

    const pages = await db.select().from(documentPages).where(eq(documentPages.documentId, id));

    const match = pages.find((p) => p.pageNumber === n);
    if (!match) {
      return c.json({ error: "Page not found" }, 404);
    }

    return c.json(match.payload);
  });
