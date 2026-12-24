import { documentTitle } from "@pdf-reader/shared";
import { Hono } from "hono";
import QRCode from "qrcode";
import { bytesToBase64, safeEqual } from "./bytes.ts";
import { all, get, getMeta, type Db } from "./db.ts";
import { importPdf } from "./import.ts";
import type { Platform } from "./platform.ts";

/**
 * Share between devices: while a share dialog is open, a device serves its
 * public PDFs to others on the same network (Wi‑Fi, or either device's
 * hotspot), and accepts PDFs they send. Files go straight from one device
 * to the other.
 *
 * ## Protocol v1
 *
 * The QR code holds `http://<host>:<port>/?token=<token>&alt=<host2>,<host3>`.
 * A device may have several addresses (Wi‑Fi plus Ethernet, a hotspot), so
 * try `GET /v1/info` on `host` and every `alt` host at once and keep the
 * first that answers.
 *
 * Every request carries the token, as `Authorization: Bearer <token>` (or
 * `?token=`); without it the answer is 401. The token stops working when the
 * dialog closes and sharing stops.
 *
 * - `GET /v1/info` → `{ protocol: 1, app: "Margin", deviceId, deviceName,
 *   platform, accepts }`. `accepts` lists optional features; `"upload"`
 *   means `POST /v1/documents` works.
 * - `GET /v1/documents` → `{ documents: [{ id, title, filename, sizeBytes,
 *   contentHash, pageCount, hasThumbnail, createdAt }] }`, newest first.
 *   `contentHash` (SHA-256 of the PDF) tells the other side which it already has.
 * - `GET /v1/documents/:id/thumbnail` → the cover, `image/jpeg`.
 * - `GET /v1/documents/:id/file` → the PDF, `application/pdf`, with
 *   `Content-Length` for progress.
 * - `POST /v1/documents` (when `accepts` has `"upload"`): the PDF as the
 *   raw body (`Content-Type: application/pdf`), its name percent-encoded in
 *   `X-Filename`. → `201 { id, duplicate }`; a PDF that's already there
 *   (same SHA-256) isn't added again (`duplicate: true`, status 200).
 *
 * Private PDFs are never listed, and asking for one by id is a 404, the same
 * as an id that doesn't exist.
 */
export const SHARE_PROTOCOL = 1;

/** Largest PDF a device accepts over the share protocol. */
export const MAX_SHARE_UPLOAD_BYTES = 512 * 1024 * 1024;

export type ShareStatus =
  | { active: false }
  | {
      active: true;
      /** What the QR code holds; null while this device isn't on any network. */
      url: string | null;
      /** Addresses other devices can reach this one on, best first. */
      hosts: string[];
      port: number;
      /** The QR code for `url`, as an SVG document; null when `url` is. */
      qrSvg: string | null;
      deviceName: string;
      /** PDFs another device will see. */
      sharedCount: number;
      /** PDFs other devices sent here since sharing started. */
      received: number;
    };

export type ShareController = {
  /** Start sharing (or, if already sharing, look at the network again). */
  start(): Promise<ShareStatus>;
  stop(): Promise<void>;
  status(): Promise<ShareStatus>;
};

/** Uploads another device may see (alias `u`): not private, and readable. */
export const SHAREABLE = "u.is_private = 0 AND u.error IS NULL";

/** 10/8, 172.16/12 and 192.168/16; not link-local 169.254/16 or CGNAT 100.64/10 (VPNs). */
export function isPrivateIpv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function shareUrl(hosts: string[], port: number, token: string): string | null {
  const [first, ...alt] = hosts;
  if (!first) return null;
  let url = `http://${first}:${port}/?token=${encodeURIComponent(token)}`;
  if (alt.length) url += `&alt=${encodeURIComponent(alt.join(","))}`;
  return url;
}

/** A fresh share token (URL-safe). */
export function newShareToken(platform: Pick<Platform, "randomBytes">) {
  return bytesToBase64(platform.randomBytes(24), true);
}

export type ShareAppOptions = {
  db: Db;
  platform: Platform;
  deviceName: string;
  /** "desktop" or "android" / "ios", for the other side to show. */
  devicePlatform: string;
  token: string;
  /** Queue a PDF another device sent; leave out to refuse uploads. */
  enqueue?: (id: string) => void;
  /** A PDF another device sent was added (not a duplicate). */
  onReceived?: (id: string) => void;
};

/** The routes another device calls, over the library (see the protocol above). */
export function createShareApp({
  db,
  platform,
  deviceName,
  devicePlatform,
  token,
  enqueue,
  onReceived,
}: ShareAppOptions) {
  return new Hono()
    .use("*", async (c, next) => {
      const header = c.req.header("authorization");
      const given = header?.startsWith("Bearer ") ? header.slice(7) : c.req.query("token");
      if (!given || !safeEqual(given, token)) {
        return c.json({ error: "Scan the QR code again." }, 401);
      }
      c.header("Cache-Control", "no-store");
      return next();
    })
    .get("/v1/info", (c) =>
      c.json({
        protocol: SHARE_PROTOCOL,
        app: "Margin",
        deviceId: getMeta(db, "device_id"),
        deviceName,
        platform: devicePlatform,
        accepts: enqueue ? ["upload"] : [],
      }),
    )
    .get("/v1/documents", (c) => c.json({ documents: shareableDocuments(db) }))
    .get("/v1/documents/:id/thumbnail", (c) => {
      const thumb = get<{ jpeg: Uint8Array }>(
        db,
        `SELECT t.jpeg FROM document_thumbnails t JOIN document_uploads u ON u.id = t.document_id
         WHERE t.document_id = ? AND ${SHAREABLE}`,
        c.req.param("id"),
      );
      if (!thumb) return c.json({ error: "Not found" }, 404);
      return c.body(new Uint8Array(thumb.jpeg), 200, { "Content-Type": "image/jpeg" });
    })
    .get("/v1/documents/:id/file", async (c) => {
      const id = c.req.param("id");
      const upload = get<{ filename: string }>(
        db,
        `SELECT u.filename FROM document_uploads u WHERE u.id = ? AND ${SHAREABLE}`,
        id,
      );
      const response = upload
        ? await platform.pdfs.response(id, {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(upload.filename)}`,
            "Cache-Control": "no-store",
          })
        : null;
      return response ?? c.json({ error: "Not found" }, 404);
    })
    .post("/v1/documents", async (c) => {
      if (!enqueue) return c.json({ error: "This device doesn't accept files." }, 405);
      const declared = Number(c.req.header("content-length") ?? 0);
      if (declared > MAX_SHARE_UPLOAD_BYTES)
        return c.json({ error: "That PDF is too large." }, 413);
      let filename = "Untitled.pdf";
      try {
        filename = decodeURIComponent(c.req.header("x-filename") ?? "") || filename;
      } catch {
        return c.json({ error: "Bad X-Filename" }, 400);
      }
      // Only the name: never a path from the other device.
      filename = filename.split(/[\\/]/).pop()!.slice(0, 255) || "Untitled.pdf";
      if (!/\.pdf$/i.test(filename)) filename += ".pdf";
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.byteLength > MAX_SHARE_UPLOAD_BYTES) {
        return c.json({ error: "That PDF is too large." }, 413);
      }
      const result = await importPdf(
        { db, platform, enqueue },
        { filename, type: "application/pdf", bytes },
        { dedupe: true },
      );
      if (!result.ok) return c.json({ error: result.error }, result.status);
      if (!result.duplicate) onReceived?.(result.id);
      return c.json({ id: result.id, duplicate: result.duplicate }, result.duplicate ? 200 : 201);
    })
    .notFound((c) => c.json({ error: "Not found" }, 404))
    .onError((error, c) => {
      console.error("[share]", c.req.method, c.req.path, error);
      return c.json({ error: "Something went wrong." }, 500);
    });
}

export type SharedDocument = {
  id: string;
  title: string;
  filename: string;
  sizeBytes: number;
  contentHash: string;
  pageCount: number | null;
  hasThumbnail: boolean;
  createdAt: string;
};

export function shareableDocuments(db: Db): SharedDocument[] {
  const rows = all<Omit<SharedDocument, "title" | "hasThumbnail"> & { hasThumbnail: number }>(
    db,
    `SELECT u.id, u.filename, u.size_bytes AS sizeBytes, u.content_hash AS contentHash,
       d.page_count AS pageCount, u.created_at AS createdAt,
       EXISTS (SELECT 1 FROM document_thumbnails t WHERE t.document_id = u.id) AS hasThumbnail
     FROM document_uploads u LEFT JOIN documents d ON d.id = u.id
     WHERE ${SHAREABLE}
     ORDER BY u.created_at DESC`,
  );
  return rows.map((row) => ({
    ...row,
    title: documentTitle(row.filename),
    hasThumbnail: Boolean(row.hasThumbnail),
  }));
}

/**
 * The status a share dialog shows, for a server listening on `port`. QR
 * codes are cached in `qr` (one per URL; the address changes rarely).
 */
export async function shareStatus({
  db,
  hosts,
  port,
  token,
  deviceName,
  received,
  qr,
}: {
  db: Db;
  hosts: string[];
  port: number;
  token: string;
  deviceName: string;
  received: number;
  qr: Map<string, string>;
}): Promise<ShareStatus> {
  const url = shareUrl(hosts, port, token);
  let qrSvg: string | null = null;
  if (url) {
    qrSvg = qr.get(url) ?? null;
    if (!qrSvg) {
      qrSvg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
      qr.clear();
      qr.set(url, qrSvg);
    }
  }
  const shared = get<{ n: number }>(
    db,
    `SELECT count(*) AS n FROM document_uploads u WHERE ${SHAREABLE}`,
  );
  return {
    active: true,
    url,
    hosts,
    port,
    qrSvg,
    deviceName,
    sharedCount: shared?.n ?? 0,
    received,
  };
}
