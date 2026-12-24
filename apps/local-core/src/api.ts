import { zValidator } from "@hono/zod-validator";
import { documentTitle, isTimeZone, minutesFor, searchBlocks } from "@pdf-reader/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  all,
  get,
  hasCaseFolding,
  nowIso,
  PARSER_VERSION,
  recordDeletion,
  run,
  transaction,
  type Db,
} from "./db.ts";
import { importPdf } from "./import.ts";
import { libraryRows, personalWordsPerMinute } from "./library.ts";
import { parseMultipart } from "./multipart.ts";
import type { Platform } from "./platform.ts";
import type { RemoteController } from "./remote.ts";
import type { ShareController } from "./share-app.ts";
import { statsDetail, statsSummary } from "./stats.ts";

export const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink"] as const;

export type LocalApiOptions = {
  db: Db;
  platform: Platform;
  /** Hand an upload to the parser. */
  enqueue: (uploadId: string) => void;
  /** Dev only: the renderer's origin (a Vite dev server) allowed to call in. */
  devOrigin?: string;
  /** Share this library with other devices (see share-app.ts). */
  share?: ShareController;
  /** Receive from and send to another device's share (see remote.ts). */
  remote?: RemoteController;
  /** Device features the page can't reach itself (the phone: camera, share sheet). */
  native?: NativeFeatures;
};

/** Things only the app around the page can do. Each is optional. */
export type NativeFeatures = {
  /** Scan a QR code; null when the reader closed the scanner. */
  scanQr?: () => Promise<string | null>;
  /** Hand the PDF to the system share sheet. */
  shareFile?: (id: string, filename: string) => Promise<void>;
};

/**
 * The desktop app's backend: the routes `apps/client/src/lib/api.ts` calls,
 * answering with the same JSON as `apps/server`, over the local library.
 * Served on `margin://app/api/*` (see main/protocol.ts); there is one
 * reader, so nothing here needs a session.
 */
export function createLocalApi({
  db,
  platform,
  enqueue,
  devOrigin,
  share,
  remote,
  native,
}: LocalApiOptions) {
  const randomUUID = () => platform.randomUUID();
  const id = z.uuid();
  const docParam = zValidator("param", z.object({ id }));

  /** 404 unless `:id` is a parsed document. */
  const requireDocument: MiddlewareHandler = async (c, next) => {
    const docId = c.req.param("id");
    if (!docId || !id.safeParse(docId).success || !documentExists(db, docId)) {
      return c.json({ error: "Not found" }, 404);
    }
    return next();
  };

  const annotations = new Hono()
    .use("*", requireDocument)
    .get("/", (c) => {
      const documentId = c.req.param("id")!;
      const bookmarks = all<{ id: string; seq: number; label: string | null; createdAt: string }>(
        db,
        `SELECT id, seq, label, created_at AS createdAt FROM bookmarks
         WHERE document_id = ? ORDER BY seq`,
        documentId,
      );
      const highlights = all<HighlightRow>(
        db,
        `${HIGHLIGHT_SELECT} WHERE document_id = ? ORDER BY start_seq, start_offset`,
        documentId,
      );
      const progress = get<{ seq: number; offset: number }>(
        db,
        `SELECT seq, "offset" FROM reading_progress WHERE document_id = ?`,
        documentId,
      );
      return c.json({ bookmarks, highlights, progress: progress ?? null });
    })
    .post(
      "/bookmarks",
      zValidator(
        "json",
        z.object({ seq: z.number().int().min(0), label: z.string().trim().max(200).optional() }),
      ),
      (c) => {
        const documentId = c.req.param("id")!;
        const { seq, label } = c.req.valid("json");
        if (!blockExists(db, documentId, seq)) return c.json({ error: "Unknown position" }, 400);
        const now = nowIso();
        const bookmark = get<{ id: string; seq: number; label: string | null; createdAt: string }>(
          db,
          `INSERT INTO bookmarks (id, document_id, seq, label, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (document_id, seq) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at
           RETURNING id, seq, label, created_at AS createdAt`,
          randomUUID(),
          documentId,
          seq,
          label || null,
          now,
          now,
        );
        return c.json(bookmark, 201);
      },
    )
    .delete(
      "/bookmarks/:bookmarkId",
      zValidator("param", z.object({ id, bookmarkId: id })),
      (c) => {
        const { id: documentId, bookmarkId } = c.req.valid("param");
        const deleted = transaction(db, () => {
          const result = run(
            db,
            "DELETE FROM bookmarks WHERE id = ? AND document_id = ?",
            bookmarkId,
            documentId,
          );
          if (result.changes) recordDeletion(db, "bookmark", bookmarkId);
          return result.changes;
        });
        if (!deleted) return c.json({ error: "Not found" }, 404);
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
      (c) => {
        const documentId = c.req.param("id")!;
        const range = c.req.valid("json");
        const quote = quoteFor(db, documentId, range);
        if (quote === null) return c.json({ error: "Invalid highlight range" }, 400);
        const now = nowIso();
        const highlight = get<HighlightRow>(
          db,
          `INSERT INTO highlights (id, document_id, start_seq, start_offset, end_seq, end_offset,
             quote, color, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           RETURNING ${HIGHLIGHT_COLUMNS}`,
          randomUUID(),
          documentId,
          range.startSeq,
          range.startOffset,
          range.endSeq,
          range.endOffset,
          quote,
          range.color,
          range.note || null,
          now,
          now,
        );
        return c.json(highlight, 201);
      },
    )
    .patch(
      "/highlights/:highlightId",
      zValidator("param", z.object({ id, highlightId: id })),
      zValidator(
        "json",
        z.object({
          color: z.enum(HIGHLIGHT_COLORS).optional(),
          note: z.string().trim().max(5_000).nullable().optional(),
        }),
      ),
      (c) => {
        const { id: documentId, highlightId } = c.req.valid("param");
        const { color, note } = c.req.valid("json");
        const highlight = get<HighlightRow>(
          db,
          `UPDATE highlights SET
             color = coalesce(?, color),
             note = CASE WHEN ? THEN ? ELSE note END,
             updated_at = ?
           WHERE id = ? AND document_id = ?
           RETURNING ${HIGHLIGHT_COLUMNS}`,
          color ?? null,
          note !== undefined ? 1 : 0,
          note || null,
          nowIso(),
          highlightId,
          documentId,
        );
        if (!highlight) return c.json({ error: "Not found" }, 404);
        return c.json(highlight);
      },
    )
    .delete(
      "/highlights/:highlightId",
      zValidator("param", z.object({ id, highlightId: id })),
      (c) => {
        const { id: documentId, highlightId } = c.req.valid("param");
        const deleted = transaction(db, () => {
          const result = run(
            db,
            "DELETE FROM highlights WHERE id = ? AND document_id = ?",
            highlightId,
            documentId,
          );
          if (result.changes) recordDeletion(db, "highlight", highlightId);
          return result.changes;
        });
        if (!deleted) return c.json({ error: "Not found" }, 404);
        return c.body(null, 204);
      },
    )
    .put(
      "/progress",
      zValidator(
        "json",
        z.object({ seq: z.number().int().min(0), offset: z.number().int().min(0).default(0) }),
      ),
      (c) => {
        const documentId = c.req.param("id")!;
        const { seq, offset } = c.req.valid("json");
        if (!blockExists(db, documentId, seq)) return c.json({ error: "Unknown position" }, 400);
        run(
          db,
          `INSERT INTO reading_progress (document_id, seq, "offset", updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (document_id) DO UPDATE SET
             seq = excluded.seq, "offset" = excluded."offset", updated_at = excluded.updated_at`,
          documentId,
          seq,
          offset,
          nowIso(),
        );
        return c.body(null, 204);
      },
    );

  const sessions = new Hono().use("*", requireDocument).put(
    "/:sessionId",
    zValidator("param", z.object({ id, sessionId: id })),
    zValidator(
      "json",
      z.object({
        startedAt: z.iso.datetime({ offset: true }),
        activeSeconds: z.number().int().min(0).max(43_200),
        startSeq: z.number().int().min(0),
        endSeq: z.number().int().min(0),
        pagesRead: z.number().int().min(0).max(100_000),
        wordsRead: z.number().int().min(0).max(10_000_000),
      }),
    ),
    (c) => {
      const { id: documentId, sessionId } = c.req.valid("param");
      const body = c.req.valid("json");
      // Totals are cumulative, so a retried or reordered heartbeat never
      // lowers a counter; active time can't exceed the time since the start.
      const now = new Date();
      const startedAt = new Date(
        Math.min(now.getTime(), Math.max(now.getTime() - DAY_MS, Date.parse(body.startedAt))),
      );
      const existing = get<{ documentId: string | null; startedAt: string }>(
        db,
        "SELECT document_id AS documentId, started_at AS startedAt FROM reading_sessions WHERE id = ?",
        sessionId,
      );
      // A session id from another document reads as missing.
      if (existing && existing.documentId !== documentId)
        return c.json({ error: "Not found" }, 404);
      const start = existing ? new Date(existing.startedAt) : startedAt;
      const elapsed = Math.floor((now.getTime() - start.getTime()) / 1000);
      const activeSeconds = Math.min(body.activeSeconds, elapsed + ELAPSED_SLACK_SECONDS);
      run(
        db,
        `INSERT INTO reading_sessions (id, document_id, started_at, last_active_at, active_seconds,
           start_seq, end_seq, pages_read, words_read, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?4)
         ON CONFLICT (id) DO UPDATE SET
           last_active_at = excluded.last_active_at,
           active_seconds = max(active_seconds, excluded.active_seconds),
           end_seq = max(end_seq, excluded.end_seq),
           pages_read = max(pages_read, excluded.pages_read),
           words_read = max(words_read, excluded.words_read),
           updated_at = excluded.updated_at`,
        sessionId,
        documentId,
        startedAt.toISOString(),
        now.toISOString(),
        activeSeconds,
        body.startSeq,
        Math.max(body.startSeq, body.endSeq),
        body.pagesRead,
        body.wordsRead,
      );
      return c.body(null, 204);
    },
  );

  const documents = new Hono()
    .route("/:id/annotations", annotations)
    .route("/:id/sessions", sessions)
    .get("/", (c) => {
      const wpm = personalWordsPerMinute(db);
      return c.json({
        items: libraryRows(db).map((row) => ({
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
          folderId: row.folderId,
          isPrivate: row.isPrivate,
        })),
      });
    })
    .post("/", async (c) => {
      const parts = parseMultipart(
        new Uint8Array(await c.req.arrayBuffer()),
        c.req.header("content-type") ?? "",
      );
      const file = parts?.find((p) => p.kind === "file" && p.name === "file");
      if (!file || file.kind !== "file") {
        return c.json({ error: "Expected multipart field `file`" }, 400);
      }
      // Optional: file it straight into a folder (e.g. added while that folder is open).
      const folderField = parts?.find((p) => p.kind === "field" && p.name === "folderId");
      const folderId =
        folderField?.kind === "field" && folderField.value ? folderField.value : null;

      const result = await importPdf(
        { db, platform, enqueue },
        { filename: file.filename, type: file.type, bytes: file.bytes },
        { folderId },
      );
      if (!result.ok) return c.json({ error: result.error }, result.status);
      return c.json({ id: result.id }, 202, { Location: `/api/documents/${result.id}/status` });
    })
    .get("/:id/status", docParam, (c) => {
      const { id: docId } = c.req.valid("param");
      c.header("Cache-Control", "no-store");
      if (documentExists(db, docId) && !isOutdated(db, docId)) {
        return c.json({ status: "completed" });
      }
      const upload = get<{ filename: string; error: string | null }>(
        db,
        "SELECT filename, error FROM document_uploads WHERE id = ?",
        docId,
      );
      if (!upload) return c.json({ error: "Not found" }, 404);
      if (upload.error) return c.json({ status: "failed", error: upload.error });
      return c.json({ status: "processing", filename: upload.filename });
    })
    .get(
      "/:id/content",
      docParam,
      zValidator(
        "query",
        z
          .object({
            fromPage: z.coerce.number().int().min(1).optional(),
            toPage: z.coerce.number().int().min(1).optional(),
          })
          .refine((q) => !q.fromPage || !q.toPage || q.fromPage <= q.toPage, {
            message: "fromPage must not be after toPage",
          }),
      ),
      (c) => {
        const { id: docId } = c.req.valid("param");
        const { fromPage, toPage } = c.req.valid("query");
        const doc = findDocument(db, docId);
        if (!doc) return c.json({ error: "Not found" }, 404);
        const blocks = all<{
          seq: number;
          kind: string;
          level: number | null;
          text: string;
          marks: string | null;
          pageStart: number;
          pageEnd: number;
          figureWidth: number | null;
          figureHeight: number | null;
        }>(
          db,
          `SELECT b.seq, b.kind, b.level, b.text, b.marks, b.page_start AS pageStart, b.page_end AS pageEnd,
             f.width AS figureWidth, f.height AS figureHeight
           FROM document_blocks b
           LEFT JOIN document_figures f ON f.document_id = b.document_id AND f.seq = b.seq
           WHERE b.document_id = ?1
             AND (?2 IS NULL OR b.page_end >= ?2)
             AND (?3 IS NULL OR b.page_start <= ?3)
           ORDER BY b.seq`,
          docId,
          fromPage ?? null,
          toPage ?? null,
        );
        c.header("Cache-Control", "private, no-cache");
        return c.json({
          id: doc.id,
          filename: doc.filename,
          pageCount: doc.pageCount,
          blocks: blocks.map(({ figureWidth, figureHeight, marks, ...block }) => ({
            ...block,
            marks: marks ? JSON.parse(marks) : [],
            figure:
              figureWidth !== null && figureHeight !== null
                ? { width: figureWidth, height: figureHeight }
                : null,
          })),
        });
      },
    )
    .get("/:id/outline", docParam, (c) => {
      const { id: docId } = c.req.valid("param");
      const doc = findDocument(db, docId);
      if (!doc) return c.json({ error: "Not found" }, 404);
      // The reader opens with the outline: don't start on text about to be replaced.
      if (isOutdated(db, docId)) {
        return c.json({ error: "This book is being updated. Try again in a moment." }, 503);
      }
      const blocks = all(
        db,
        `SELECT seq, kind, level, page_start AS pageStart, page_end AS pageEnd, words,
           length(text) AS chars, CASE WHEN kind = 'heading' THEN text END AS heading
         FROM document_blocks WHERE document_id = ? ORDER BY seq`,
        docId,
      );
      c.header("Cache-Control", "private, no-cache");
      return c.json({ id: doc.id, filename: doc.filename, pageCount: doc.pageCount, blocks });
    })
    .get(
      "/:id/search",
      docParam,
      zValidator(
        "query",
        z.object({
          q: z.string().trim().min(2).max(200),
          limit: z.coerce.number().int().min(1).max(500).default(200),
        }),
      ),
      (c) => {
        const { id: docId } = c.req.valid("param");
        const { q, limit } = c.req.valid("query");
        if (!documentExists(db, docId)) return c.json({ error: "Not found" }, 404);
        // instr(js_lower()) narrows the rows; searchBlocks finds every match in them.
        // Without js_lower (the phone), searchBlocks scans the whole book.
        const rows = hasCaseFolding(db)
          ? all<{ seq: number; text: string; pageStart: number }>(
              db,
              `SELECT seq, text, page_start AS pageStart FROM document_blocks
               WHERE document_id = ? AND kind != 'figure' AND instr(js_lower(text), js_lower(?)) > 0
               ORDER BY seq`,
              docId,
              q,
            )
          : all<{ seq: number; text: string; pageStart: number }>(
              db,
              `SELECT seq, text, page_start AS pageStart FROM document_blocks
               WHERE document_id = ? AND kind != 'figure' ORDER BY seq`,
              docId,
            );
        return c.json(searchBlocks(rows, q, limit));
      },
    )
    .get(
      "/:id/figures/:seq",
      zValidator("param", z.object({ id, seq: z.coerce.number().int().min(0) })),
      (c) => {
        const { id: docId, seq } = c.req.valid("param");
        const figure = get<{ png: Uint8Array }>(
          db,
          "SELECT png FROM document_figures WHERE document_id = ? AND seq = ?",
          docId,
          seq,
        );
        if (!figure) return c.json({ error: "Not found" }, 404);
        return c.body(new Uint8Array(figure.png), 200, {
          "Content-Type": "image/png",
          "Cache-Control": "private, max-age=31536000, immutable",
        });
      },
    )
    .get("/:id/thumbnail", docParam, (c) => {
      const { id: docId } = c.req.valid("param");
      const thumb = get<{ jpeg: Uint8Array }>(
        db,
        "SELECT jpeg FROM document_thumbnails WHERE document_id = ?",
        docId,
      );
      if (!thumb) return c.json({ error: "Not found" }, 404);
      return c.body(new Uint8Array(thumb.jpeg), 200, {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=31536000, immutable",
      });
    })
    .patch(
      "/:id",
      docParam,
      zValidator(
        "json",
        z.object({
          coverColor: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .transform((v) => v.toLowerCase())
            .nullable(),
        }),
      ),
      (c) => {
        const { id: docId } = c.req.valid("param");
        const { coverColor } = c.req.valid("json");
        const result = run(
          db,
          "UPDATE documents SET cover_color = ?, updated_at = ? WHERE id = ?",
          coverColor,
          nowIso(),
          docId,
        );
        if (!result.changes) return c.json({ error: "Not found" }, 404);
        return c.json({ id: docId, coverColor });
      },
    )
    .put(
      "/:id/folder",
      docParam,
      zValidator("json", z.object({ folderId: id.nullable() })),
      (c) => {
        // Works for PDFs still being read too: the folder lives on the upload.
        const { id: docId } = c.req.valid("param");
        const { folderId } = c.req.valid("json");
        if (folderId && !folderExists(db, folderId)) {
          return c.json({ error: "Folder not found" }, 404);
        }
        const result = run(
          db,
          "UPDATE document_uploads SET folder_id = ?, updated_at = ? WHERE id = ?",
          folderId,
          nowIso(),
          docId,
        );
        if (!result.changes) return c.json({ error: "Not found" }, 404);
        return c.json({ id: docId, folderId });
      },
    )
    .put(
      "/:id/private",
      docParam,
      zValidator("json", z.object({ isPrivate: z.boolean() })),
      (c) => {
        // On the upload, like the folder: a PDF can be kept private while it's still being read.
        const { id: docId } = c.req.valid("param");
        const { isPrivate } = c.req.valid("json");
        const result = run(
          db,
          "UPDATE document_uploads SET is_private = ?, updated_at = ? WHERE id = ?",
          isPrivate ? 1 : 0,
          nowIso(),
          docId,
        );
        if (!result.changes) return c.json({ error: "Not found" }, 404);
        return c.json({ id: docId, isPrivate });
      },
    )
    .delete("/:id", docParam, async (c) => {
      const { id: docId } = c.req.valid("param");
      // Removing the upload removes the document; blocks, figures, bookmarks,
      // highlights and progress cascade, reading sessions keep their history.
      const deleted = transaction(db, () => {
        const result = run(db, "DELETE FROM document_uploads WHERE id = ?", docId);
        if (result.changes) recordDeletion(db, "document", docId);
        return result.changes;
      });
      if (!deleted) return c.json({ error: "Not found" }, 404);
      await platform.pdfs.remove(docId);
      return c.body(null, 204);
    });

  const timeZone = z.string().max(64).default("UTC").refine(isTimeZone, {
    message: "Unknown time zone",
  });

  const stats = new Hono()
    .get("/summary", zValidator("query", z.object({ tz: timeZone })), (c) =>
      c.json(statsSummary(db, c.req.valid("query").tz)),
    )
    .get("/reading-rate", (c) => c.json({ wordsPerMinute: personalWordsPerMinute(db) }))
    .get(
      "/detail",
      zValidator(
        "query",
        z.object({ tz: timeZone, weeks: z.coerce.number().int().min(1).max(104).default(26) }),
      ),
      (c) => {
        const { tz, weeks } = c.req.valid("query");
        return c.json(statsDetail(db, tz, weeks));
      },
    );

  const highlights = new Hono().get(
    "/",
    zValidator("query", z.object({ limit: z.coerce.number().int().min(1).max(5_000).optional() })),
    (c) => {
      const { limit } = c.req.valid("query");
      const section = (column: string) => `(
        SELECT b.${column} FROM document_blocks b
        WHERE b.document_id = h.document_id AND b.kind = 'heading' AND b.seq <= h.start_seq
        ORDER BY b.seq DESC LIMIT 1)`;
      const rows = all<
        HighlightRow & {
          documentId: string;
          filename: string;
          sectionSeq: number | null;
          sectionText: string | null;
        }
      >(
        db,
        `SELECT h.id, h.start_seq AS startSeq, h.start_offset AS startOffset, h.end_seq AS endSeq,
           h.end_offset AS endOffset, h.quote, h.color, h.note, h.created_at AS createdAt,
           h.updated_at AS updatedAt, d.id AS documentId, d.filename,
           ${section("seq")} AS sectionSeq, ${section("text")} AS sectionText
         FROM highlights h JOIN documents d ON d.id = h.document_id
         ORDER BY h.created_at DESC, h.id DESC
         LIMIT ?`,
        limit ?? -1,
      );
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

  // The one local reader: a member with no limits (the web's invite-only
  // gate applies to cloud save, not to this computer).
  const folderName = z
    .string()
    .trim()
    .min(1, "Give the folder a name.")
    .max(80, "Folder names can be up to 80 characters.");
  const folders = new Hono()
    .get("/", (c) =>
      c.json({
        folders: all<FolderRow>(
          db,
          `SELECT f.id, f.name, f.created_at AS createdAt, f.updated_at AS updatedAt,
             (SELECT count(*) FROM document_uploads u WHERE u.folder_id = f.id) AS documentCount
           FROM folders f ORDER BY f.name COLLATE NOCASE`,
        ),
      }),
    )
    .post("/", zValidator("json", z.object({ name: folderName }), validationError), (c) => {
      const { name } = c.req.valid("json");
      const existing = folderNamed(db, name);
      if (existing) return c.json({ error: duplicateName(existing) }, 409);
      const now = nowIso();
      const folder = get<FolderRow>(
        db,
        `INSERT INTO folders (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
         RETURNING id, name, created_at AS createdAt, updated_at AS updatedAt, 0 AS documentCount`,
        randomUUID(),
        name,
        now,
        now,
      );
      return c.json(folder, 201);
    })
    .patch(
      "/:folderId",
      zValidator("param", z.object({ folderId: id })),
      zValidator("json", z.object({ name: folderName }), validationError),
      (c) => {
        const { folderId } = c.req.valid("param");
        const { name } = c.req.valid("json");
        const other = folderNamed(db, name);
        if (other && other.id !== folderId) return c.json({ error: duplicateName(other) }, 409);
        const folder = get<FolderRow>(
          db,
          `UPDATE folders SET name = ?, updated_at = ? WHERE id = ?
           RETURNING id, name, created_at AS createdAt, updated_at AS updatedAt,
             (SELECT count(*) FROM document_uploads u WHERE u.folder_id = folders.id) AS documentCount`,
          name,
          nowIso(),
          folderId,
        );
        if (!folder) return c.json({ error: "Folder not found" }, 404);
        return c.json(folder);
      },
    )
    .delete("/:folderId", zValidator("param", z.object({ folderId: id })), (c) => {
      // The PDFs stay in the library, just no longer in this folder.
      const { folderId } = c.req.valid("param");
      const deleted = transaction(db, () => {
        const now = nowIso();
        run(
          db,
          "UPDATE document_uploads SET folder_id = NULL, updated_at = ? WHERE folder_id = ?",
          now,
          folderId,
        );
        const result = run(db, "DELETE FROM folders WHERE id = ?", folderId);
        if (result.changes) recordDeletion(db, "folder", folderId);
        return result.changes;
      });
      if (!deleted) return c.json({ error: "Folder not found" }, 404);
      return c.body(null, 204);
    });

  const access = new Hono().get("/me", (c) =>
    c.json({
      user: { id: "local", name: "", email: "" },
      access: "member",
      request: null,
      limits: null,
    }),
  );

  // Share to phone: on while the dialog is open (it polls GET to follow network changes).
  const sharing = new Hono()
    .use("*", async (c, next) => {
      if (!share) return c.json({ error: "Sharing isn't available here." }, 404);
      c.header("Cache-Control", "no-store");
      return next();
    })
    .get("/", async (c) => c.json(await share!.status()))
    .post("/", async (c) => c.json(await share!.start()))
    .delete("/", async (c) => {
      await share!.stop();
      return c.body(null, 204);
    });

  // Receive from / send to another device that's sharing (see remote.ts).
  const remoteRoutes = new Hono()
    .use("*", async (c, next) => {
      if (!remote) return c.json({ error: "Receiving isn't available here." }, 404);
      c.header("Cache-Control", "no-store");
      return next();
    })
    .get("/", (c) => c.json(remote!.status()))
    .post(
      "/connect",
      zValidator("json", z.object({ url: z.string().min(1).max(2000) }), validationError),
      async (c) => {
        const result = await remote!.connect(c.req.valid("json").url);
        return "error" in result ? c.json(result, 400) : c.json(result);
      },
    )
    .post(
      "/receive",
      zValidator(
        "json",
        z.object({ ids: z.array(z.string().min(1)).min(1).max(500) }),
        validationError,
      ),
      (c) => c.json(remote!.receive(c.req.valid("json").ids)),
    )
    .post(
      "/send",
      zValidator("json", z.object({ ids: z.array(id).min(1).max(500) }), validationError),
      (c) => c.json(remote!.send(c.req.valid("json").ids)),
    )
    .get("/thumbnail/:remoteId", async (c) => {
      const res = await remote!.thumbnail(c.req.param("remoteId"));
      return res ?? c.json({ error: "Not found" }, 404);
    })
    .delete("/", (c) => {
      remote!.disconnect();
      return c.body(null, 204);
    });

  // What the app around the page can do (the phone's camera and share sheet).
  const nativeRoutes = new Hono()
    .get("/", (c) =>
      c.json({ scanQr: Boolean(native?.scanQr), shareFile: Boolean(native?.shareFile) }),
    )
    .post("/scan", async (c) => {
      if (!native?.scanQr) return c.json({ error: "There's no camera here." }, 404);
      return c.json({ url: await native.scanQr() });
    })
    .post("/share/:id", docParam, async (c) => {
      if (!native?.shareFile) return c.json({ error: "Sharing files isn't available here." }, 404);
      const { id: docId } = c.req.valid("param");
      const upload = get<{ filename: string }>(
        db,
        "SELECT filename FROM document_uploads WHERE id = ?",
        docId,
      );
      if (!upload) return c.json({ error: "Not found" }, 404);
      await native.shareFile(docId, upload.filename);
      return c.body(null, 204);
    });

  const app = new Hono();
  if (devOrigin) app.use("/api/*", cors({ origin: devOrigin, credentials: true }));
  app
    .route("/api/documents", documents)
    .route("/api/stats", stats)
    .route("/api/highlights", highlights)
    .route("/api/folders", folders)
    .route("/api/access", access)
    .route("/api/share", sharing)
    .route("/api/remote", remoteRoutes)
    .route("/api/native", nativeRoutes)
    .notFound((c) => c.json({ error: "Not found" }, 404))
    .onError((error, c) => {
      console.error("[api]", c.req.method, c.req.path, error);
      return c.json({ error: "Something went wrong." }, 500);
    });
  return app;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Slack on top of wall-clock time for heartbeat timing and clock skew. */
const ELAPSED_SLACK_SECONDS = 60;
const MAX_HIGHLIGHT_BLOCKS = 200;

type HighlightRow = {
  id: string;
  startSeq: number;
  startOffset: number;
  endSeq: number;
  endOffset: number;
  quote: string;
  color: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
};

const HIGHLIGHT_COLUMNS = `id, start_seq AS startSeq, start_offset AS startOffset, end_seq AS endSeq,
  end_offset AS endOffset, quote, color, note, created_at AS createdAt, updated_at AS updatedAt`;
const HIGHLIGHT_SELECT = `SELECT ${HIGHLIGHT_COLUMNS} FROM highlights`;

function documentExists(db: Db, id: string) {
  return Boolean(get(db, "SELECT 1 FROM documents WHERE id = ?", id));
}

/** Parsed by an older parser version and waiting to be parsed again. */
function isOutdated(db: Db, id: string) {
  return Boolean(
    get(db, "SELECT 1 FROM documents WHERE id = ? AND parser_version < ?", id, PARSER_VERSION),
  );
}

type FolderRow = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  documentCount: number;
};

function folderExists(db: Db, id: string) {
  return Boolean(get(db, "SELECT 1 FROM folders WHERE id = ?", id));
}

/** The folder with this name (names are unique, ignoring case), if any. */
function folderNamed(db: Db, name: string) {
  return get<{ id: string; name: string }>(db, "SELECT id, name FROM folders WHERE name = ?", name);
}

function duplicateName(existing: { name: string }) {
  return `There's already a folder called “${existing.name}”.`;
}

/** Validation failures as `{ error }` with the first message, for showing as-is. */
function validationError(
  result: { success: boolean; error?: { issues: Array<{ message: string }> } },
  c: { json: (body: unknown, status: 400) => Response },
) {
  if (!result.success) {
    return c.json({ error: result.error?.issues[0]?.message ?? "Invalid request" }, 400);
  }
}

function findDocument(db: Db, id: string) {
  return get<{ id: string; filename: string; pageCount: number }>(
    db,
    "SELECT id, filename, page_count AS pageCount FROM documents WHERE id = ?",
    id,
  );
}

function blockExists(db: Db, documentId: string, seq: number) {
  return Boolean(
    get(db, "SELECT 1 FROM document_blocks WHERE document_id = ? AND seq = ?", documentId, seq),
  );
}

/**
 * The text covered by a highlight range, or null if the range is invalid
 * (reversed, empty, out of bounds, or unreasonably long).
 */
function quoteFor(
  db: Db,
  documentId: string,
  r: { startSeq: number; startOffset: number; endSeq: number; endOffset: number },
): string | null {
  if (r.endSeq < r.startSeq || r.endSeq - r.startSeq > MAX_HIGHLIGHT_BLOCKS) return null;
  if (r.endSeq === r.startSeq && r.endOffset <= r.startOffset) return null;
  const rows = all<{ seq: number; text: string }>(
    db,
    "SELECT seq, text FROM document_blocks WHERE document_id = ? AND seq BETWEEN ? AND ? ORDER BY seq",
    documentId,
    r.startSeq,
    r.endSeq,
  );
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
