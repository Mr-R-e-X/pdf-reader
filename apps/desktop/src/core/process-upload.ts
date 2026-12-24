import { readFile } from "node:fs/promises";
import { parseForReading } from "@pdf-reader/pdf-reader";
import {
  markFailed,
  parseFailureMessage,
  saveParsed,
  uploadToParse,
  type Db,
  type ParsedUpload,
  type ProcessResult,
} from "@pdf-reader/local-core";

export {
  markFailed,
  pendingUploads,
  PROCESSING_FAILED,
  UNREADABLE_PDF,
  type ProcessResult,
} from "@pdf-reader/local-core";

/** Parse a PDF into reading text, figures and a cover (no database). */
export function parseUpload(
  bytes: Uint8Array,
  options: { concurrency?: number } = {},
): Promise<ParsedUpload> {
  return parseForReading(bytes, options);
}

/**
 * Parse an upload's PDF on this computer and save the reading text, figures
 * and cover in one transaction (see saveParsed). Parsing happens before the
 * transaction, so the write lock is held only briefly.
 */
export async function processUpload(
  db: Db,
  uploadId: string,
  pdfPath: string,
  options: { concurrency?: number } = {},
): Promise<ProcessResult> {
  // Deleted while queued, failed already, or parsed already.
  if (!uploadToParse(db, uploadId)) return { status: "skipped" };
  try {
    const bytes = new Uint8Array(await readFile(pdfPath));
    return saveParsed(db, uploadId, await parseUpload(bytes, options));
  } catch (error) {
    const message = parseFailureMessage(error);
    markFailed(db, uploadId, message);
    return { status: "failed", error: message };
  }
}
