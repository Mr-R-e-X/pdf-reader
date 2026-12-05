import {
  assembleBlocks,
  PageLimitError,
  parsePdfChunks,
  renderThumbnail,
  type PageBlock,
  type PageFigure,
} from "@pdf-reader/pdf-reader";
import { and, eq } from "drizzle-orm";
import { FatalError, getWorkflowMetadata } from "workflow";
import { db } from "#db/client";
import {
  documentBlocks,
  documentFigures,
  documentPages,
  documents,
  documentThumbnails,
  documentUploads,
} from "#db/schema";
import { env } from "../lib/env.ts";
import { childLogger } from "../lib/logger.ts";
import { isReaderFacing, LIMIT_CEILING, tooManyPagesError, UNREADABLE_PDF } from "./limits.ts";

const BLOCK_INSERT_BATCH = 1_000;
const PROCESSING_FAILED = "Couldn’t process this PDF after retrying.";

export async function processPdfUpload(uploadId: string) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  try {
    await parseAndSavePdf(uploadId, workflowRunId);
  } catch (error) {
    // Step errors arrive serialized, so the reader-facing ones are matched by message.
    await recordUploadFailure(
      uploadId,
      workflowRunId,
      error instanceof Error && isReaderFacing(error.message) ? error.message : PROCESSING_FAILED,
    );
    throw error;
  }
}

async function parseAndSavePdf(uploadId: string, workflowRunId: string) {
  "use step";

  const log = childLogger("pdf-processing", { uploadId, runId: workflowRunId });
  const started = performance.now();
  try {
    const result = await savePdf(uploadId, workflowRunId);
    if (result) {
      log.info({ ...result, durationMs: Math.round(performance.now() - started) }, "PDF processed");
    } else {
      log.info("PDF processing skipped: already done or superseded");
    }
  } catch (error) {
    // Logged per attempt; the runtime retries the step (see maxRetries).
    log.error(
      { err: error, durationMs: Math.round(performance.now() - started) },
      "PDF processing attempt failed",
    );
    throw error;
  }
}
parseAndSavePdf.maxRetries = 3;

/** Parse the PDF and save everything in one transaction; null when there's nothing to do. */
async function savePdf(uploadId: string, workflowRunId: string) {
  return db.transaction(async (tx) => {
    const [upload] = await tx
      .select()
      .from(documentUploads)
      .where(eq(documentUploads.id, uploadId))
      .for("update");

    // A retry after commit, or a run orphaned before dispatch committed, has no work to do.
    if (!upload?.pdf || upload.workflowRunId !== workflowRunId) return null;

    const pageBlocks: Array<{ pageNumber: number; blocks: PageBlock[]; figures: PageFigure[] }> =
      [];

    // Pages are parsed in parallel chunks and each chunk is inserted as soon
    // as it's ready, while the remaining chunks keep parsing. Everything runs
    // in this one transaction, so the document only becomes visible (status
    // "completed") once every page is saved; any failure rolls it all back.
    try {
      await parsePdfChunks(
        new Uint8Array(upload.pdf.buffer, upload.pdf.byteOffset, upload.pdf.byteLength),
        { concurrency: env.PDF_PARSE_CONCURRENCY, maxPages: LIMIT_CEILING.maxPdfPages },
        {
          // The document row must exist before its pages (foreign key).
          onStart: async ({ pageCount }) => {
            await tx.insert(documents).values({
              id: upload.id,
              userId: upload.userId,
              filename: upload.filename,
              createdAt: upload.createdAt,
              pageCount,
            });
          },
          onChunk: async ({ pages }) => {
            if (pages.length === 0) return;
            for (const { pageNumber, blocks, figures } of pages) {
              pageBlocks.push({ pageNumber, blocks, figures });
            }
            await tx.insert(documentPages).values(
              pages.map((page) => ({
                documentId: upload.id,
                pageNumber: page.pageNumber,
                // Figure images are stored once, in document_figures.
                payload: {
                  ...page,
                  figures: page.figures.map(({ png: _png, ...meta }) => ({ ...meta, png: "" })),
                },
              })),
            );
          },
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        ["InvalidPDFException", "PasswordException", "FormatError"].includes(error.name)
      ) {
        throw new FatalError(UNREADABLE_PDF);
      }
      // Per-member limits are checked at upload; this is the server-wide backstop.
      if (error instanceof PageLimitError) {
        throw new FatalError(tooManyPagesError(error.pageCount, error.maxPages));
      }
      throw error;
    }

    // Reflowable reading text needs every page (headers repeat across pages,
    // paragraphs continue across them), so it's assembled once all are parsed.
    const blocks = assembleBlocks(pageBlocks);
    for (let i = 0; i < blocks.length; i += BLOCK_INSERT_BATCH) {
      await tx.insert(documentBlocks).values(
        blocks.slice(i, i + BLOCK_INSERT_BATCH).map((block) => ({
          documentId: upload.id,
          seq: block.seq,
          kind: block.kind,
          level: block.level ?? null,
          text: block.text,
          marks: block.marks ?? null,
          pageStart: block.pageStart,
          pageEnd: block.pageEnd,
        })),
      );
    }

    const pngs = new Map(
      pageBlocks.flatMap((p) =>
        p.figures.map((f) => [`${p.pageNumber}:${f.index}`, f.png] as const),
      ),
    );
    for (const block of blocks) {
      if (!block.figure) continue;
      const png = pngs.get(`${block.figure.page}:${block.figure.index}`);
      if (!png) continue;
      await tx.insert(documentFigures).values({
        documentId: upload.id,
        seq: block.seq,
        width: block.figure.width,
        height: block.figure.height,
        png: Buffer.from(png, "base64"),
      });
    }

    // Library cover. Best effort: a page that won't render just keeps the
    // generated cover, it never fails the upload.
    const thumbnail = await renderThumbnail(upload.pdf).catch(() => null);
    if (thumbnail) {
      await tx.insert(documentThumbnails).values({
        documentId: upload.id,
        width: thumbnail.width,
        height: thumbnail.height,
        jpeg: Buffer.from(thumbnail.jpeg),
      });
    }

    await tx.update(documentUploads).set({ pdf: null }).where(eq(documentUploads.id, upload.id));
    return {
      pageCount: pageBlocks.length,
      blockCount: blocks.length,
      figureCount: blocks.filter((b) => b.figure).length,
      hasThumbnail: Boolean(thumbnail),
    };
  });
}

async function recordUploadFailure(uploadId: string, workflowRunId: string, error: string) {
  "use step";

  childLogger("pdf-processing", { uploadId, runId: workflowRunId }).warn(
    { reason: error },
    "PDF processing failed",
  );
  await db
    .update(documentUploads)
    .set({ pdf: null, error })
    .where(and(eq(documentUploads.id, uploadId), eq(documentUploads.workflowRunId, workflowRunId)));
}
