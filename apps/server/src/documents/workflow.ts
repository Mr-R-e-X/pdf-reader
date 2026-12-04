import { parsePdf } from "@pdf-reader/pdf-reader";
import { and, eq } from "drizzle-orm";
import { FatalError, getWorkflowMetadata } from "workflow";
import { db } from "#db/client";
import { documentPages, documents, documentUploads } from "#db/schema";

const UNREADABLE_PDF = "This PDF is invalid or password-protected.";
const PROCESSING_FAILED = "Couldn’t process this PDF after retrying.";

export async function processPdfUpload(uploadId: string) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  try {
    await parseAndSavePdf(uploadId, workflowRunId);
  } catch (error) {
    await recordUploadFailure(
      uploadId,
      workflowRunId,
      error instanceof Error && error.message === UNREADABLE_PDF
        ? UNREADABLE_PDF
        : PROCESSING_FAILED,
    );
    throw error;
  }
}

async function parseAndSavePdf(uploadId: string, workflowRunId: string) {
  "use step";

  await db.transaction(async (tx) => {
    const [upload] = await tx
      .select()
      .from(documentUploads)
      .where(eq(documentUploads.id, uploadId))
      .for("update");

    // A retry after commit, or a run orphaned before dispatch committed, has no work to do.
    if (!upload?.pdf || upload.workflowRunId !== workflowRunId) return;

    let parsed;
    try {
      parsed = await parsePdf(
        new Uint8Array(upload.pdf.buffer, upload.pdf.byteOffset, upload.pdf.byteLength),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        ["InvalidPDFException", "PasswordException", "FormatError"].includes(error.name)
      ) {
        throw new FatalError(UNREADABLE_PDF);
      }
      throw error;
    }

    await tx.insert(documents).values({
      id: upload.id,
      filename: upload.filename,
      createdAt: upload.createdAt,
      pageCount: parsed.pageCount,
    });

    if (parsed.pages.length > 0) {
      await tx.insert(documentPages).values(
        parsed.pages.map((page) => ({
          documentId: upload.id,
          pageNumber: page.pageNumber,
          payload: page,
        })),
      );
    }

    await tx.update(documentUploads).set({ pdf: null }).where(eq(documentUploads.id, upload.id));
  });
}
parseAndSavePdf.maxRetries = 3;

async function recordUploadFailure(uploadId: string, workflowRunId: string, error: string) {
  "use step";

  await db
    .update(documentUploads)
    .set({ pdf: null, error })
    .where(and(eq(documentUploads.id, uploadId), eq(documentUploads.workflowRunId, workflowRunId)));
}
