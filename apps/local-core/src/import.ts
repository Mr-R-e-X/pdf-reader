import { isPdfUpload } from "@pdf-reader/shared";
import { get, nowIso, run, type Db } from "./db.ts";
import type { Platform } from "./platform.ts";

export const NOT_A_PDF = "Only PDF files can be added.";

export type ImportResult =
  | { ok: true; id: string; duplicate: boolean }
  | { ok: false; status: 404 | 415; error: string };

/**
 * Add a PDF to the library and queue it for parsing. With `dedupe`, a PDF
 * that's already here (same SHA-256) isn't added twice: the answer is the
 * one already in the library. Used by uploads, the share protocol and the
 * phone's "Open with" / "Share to".
 */
export async function importPdf(
  { db, platform, enqueue }: { db: Db; platform: Platform; enqueue: (id: string) => void },
  file: { filename: string; type: string; bytes: Uint8Array },
  options: { folderId?: string | null; dedupe?: boolean } = {},
): Promise<ImportResult> {
  const { bytes } = file;
  const folderId = options.folderId ?? null;
  if (folderId && !get(db, "SELECT 1 FROM folders WHERE id = ?", folderId)) {
    return { ok: false, status: 404, error: "Folder not found" };
  }
  if (!isPdfUpload(file.filename, file.type, bytes)) {
    return { ok: false, status: 415, error: NOT_A_PDF };
  }
  const hash = await platform.sha256(bytes);
  if (options.dedupe) {
    const existing = get<{ id: string }>(
      db,
      "SELECT id FROM document_uploads WHERE content_hash = ? AND error IS NULL ORDER BY created_at LIMIT 1",
      hash,
    );
    if (existing) return { ok: true, id: existing.id, duplicate: true };
  }

  const id = platform.randomUUID();
  await platform.pdfs.write(id, bytes);
  insertUpload(db, { id, filename: file.filename, size: bytes.byteLength, hash, folderId });
  enqueue(id);
  return { ok: true, id, duplicate: false };
}

/**
 * Like `importPdf`, for a PDF already in the store as `id` (downloaded
 * there). A duplicate or a file that isn't a PDF is removed from the store.
 */
export async function importStored(
  { db, platform, enqueue }: { db: Db; platform: Platform; enqueue: (id: string) => void },
  id: string,
  filename: string,
): Promise<ImportResult> {
  const bytes = await platform.pdfs.read(id);
  if (!bytes || !isPdfUpload(filename, "application/pdf", bytes)) {
    await platform.pdfs.remove(id);
    return { ok: false, status: 415, error: NOT_A_PDF };
  }
  const hash = await platform.sha256(bytes);
  const existing = get<{ id: string }>(
    db,
    "SELECT id FROM document_uploads WHERE content_hash = ? AND error IS NULL ORDER BY created_at LIMIT 1",
    hash,
  );
  if (existing) {
    await platform.pdfs.remove(id);
    return { ok: true, id: existing.id, duplicate: true };
  }
  insertUpload(db, { id, filename, size: bytes.byteLength, hash, folderId: null });
  enqueue(id);
  return { ok: true, id, duplicate: false };
}

function insertUpload(
  db: Db,
  u: { id: string; filename: string; size: number; hash: string; folderId: string | null },
) {
  const now = nowIso();
  run(
    db,
    `INSERT INTO document_uploads (id, filename, size_bytes, content_hash, folder_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    u.id,
    u.filename,
    u.size,
    u.hash,
    u.folderId,
    now,
    now,
  );
}

/** Whether a PDF with this SHA-256 is already in the library. */
export function hasContentHash(db: Db, hash: string) {
  return Boolean(
    get(db, "SELECT 1 FROM document_uploads WHERE content_hash = ? AND error IS NULL", hash),
  );
}
