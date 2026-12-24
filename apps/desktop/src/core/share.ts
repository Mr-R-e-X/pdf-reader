import { randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { Readable } from "node:stream";
import { getRequestListener } from "@hono/node-server";
import { documentTitle } from "@pdf-reader/shared";
import { Hono } from "hono";
import QRCode from "qrcode";
import { all, get, getMeta, type Db } from "./db.ts";
import { pdfPathFor } from "./api.ts";

/**
 * Share to phone: while the "Share to phone" dialog is open, this computer
 * serves its public PDFs to phones on the same network (Wi‑Fi, or either
 * device's hotspot). Files go straight from this computer to the phone.
 *
 * ## Protocol v1 (for the Margin mobile app)
 *
 * The QR code holds `http://<host>:<port>/?token=<token>&alt=<host2>,<host3>`.
 * The computer may have several addresses (Wi‑Fi plus Ethernet, a hotspot),
 * so try `GET /v1/info` on `host` and every `alt` host at once and keep the
 * first that answers.
 *
 * Every request carries the token, as `Authorization: Bearer <token>` (or
 * `?token=`); without it the answer is 401. The token stops working when the
 * dialog closes and sharing stops.
 *
 * - `GET /v1/info` → `{ protocol: 1, app: "Margin", deviceId, deviceName }`
 * - `GET /v1/documents` → `{ documents: [{ id, title, filename, sizeBytes,
 *   contentHash, pageCount, hasThumbnail, createdAt }] }`, newest first.
 *   `contentHash` (SHA-256 of the PDF) tells the phone which it already has.
 * - `GET /v1/documents/:id/thumbnail` → the cover, `image/jpeg`.
 * - `GET /v1/documents/:id/file` → the PDF, `application/pdf`, with
 *   `Content-Length` for progress.
 *
 * Private PDFs are never listed, and asking for one by id is a 404, the same
 * as an id that doesn't exist.
 */
export const SHARE_PROTOCOL = 1;

export type ShareStatus =
  | { active: false }
  | {
      active: true;
      /** What the QR code holds; null while this computer isn't on any network. */
      url: string | null;
      /** Addresses phones can reach this computer on, best first. */
      hosts: string[];
      port: number;
      /** The QR code for `url`, as an SVG document; null when `url` is. */
      qrSvg: string | null;
      deviceName: string;
      /** PDFs a phone will see. */
      sharedCount: number;
    };

export type ShareController = {
  /** Start sharing (or, if already sharing, look at the network again). */
  start(): Promise<ShareStatus>;
  stop(): Promise<void>;
  status(): Promise<ShareStatus>;
};

type Interfaces = ReturnType<typeof networkInterfaces>;

/**
 * Docker, VMs and VPNs: addresses a phone on the same Wi‑Fi can't reach.
 * Not hotspots: Windows' is "Local Area Connection* N", macOS Internet
 * Sharing's is "bridge100"; both are kept.
 */
const VIRTUAL_INTERFACE =
  /^(lo\d*$|docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|utun|tailscale|wg|zt|awdl|llw)|vethernet|virtualbox|vmware|hyper-v|loopback/i;
const WIFI_INTERFACE = /^(wl|wlan|wi-?fi)|wireless/i;
const WIRED_INTERFACE = /^(en|eth|ethernet)/i;

/**
 * This computer's local network addresses (IPv4), best first: Wi‑Fi, then
 * Ethernet, then anything else private, such as the adapter a Windows
 * hotspot or a phone's USB tethering adds. Hotspots hand out ordinary private
 * addresses (an iPhone 172.20.10.x, Android 192.168.43.x or a random
 * 10.x / 192.168.x), so they're kept like any home network.
 */
export function lanAddresses(interfaces: Interfaces = networkInterfaces()): string[] {
  const found: Array<{ address: string; rank: number; order: number }> = [];
  let order = 0;
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries || VIRTUAL_INTERFACE.test(name)) continue;
    const rank = WIFI_INTERFACE.test(name) ? 0 : WIRED_INTERFACE.test(name) ? 1 : 2;
    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal || !isPrivateIpv4(entry.address)) continue;
      if (!found.some((f) => f.address === entry.address)) {
        found.push({ address: entry.address, rank, order: order++ });
      }
    }
  }
  return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map((f) => f.address);
}

/** 10/8, 172.16/12 and 192.168/16; not link-local 169.254/16 or CGNAT 100.64/10 (VPNs). */
function isPrivateIpv4(address: string) {
  const [a, b] = address.split(".").map(Number) as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function shareUrl(hosts: string[], port: number, token: string): string | null {
  const [first, ...alt] = hosts;
  if (!first) return null;
  const url = new URL(`http://${first}:${port}/`);
  url.searchParams.set("token", token);
  if (alt.length) url.searchParams.set("alt", alt.join(","));
  return url.toString();
}

/** The routes a phone calls, over the library (see the protocol above). */
export function createShareApp({
  db,
  pdfDir,
  deviceName,
  token,
}: {
  db: Db;
  pdfDir: string;
  deviceName: string;
  token: string;
}) {
  const expected = Buffer.from(token);
  const authorized = (given: string | undefined) => {
    if (!given) return false;
    const candidate = Buffer.from(given);
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  };

  return new Hono()
    .use("*", async (c, next) => {
      const header = c.req.header("authorization");
      const given = header?.startsWith("Bearer ") ? header.slice(7) : c.req.query("token");
      if (!authorized(given)) return c.json({ error: "Scan the QR code again." }, 401);
      c.header("Cache-Control", "no-store");
      return next();
    })
    .get("/v1/info", (c) =>
      c.json({
        protocol: SHARE_PROTOCOL,
        app: "Margin",
        deviceId: getMeta(db, "device_id"),
        deviceName,
      }),
    )
    .get("/v1/documents", (c) => {
      const rows = all<{
        id: string;
        filename: string;
        sizeBytes: number;
        contentHash: string;
        pageCount: number | null;
        hasThumbnail: number;
        createdAt: string;
      }>(
        db,
        `SELECT u.id, u.filename, u.size_bytes AS sizeBytes, u.content_hash AS contentHash,
           d.page_count AS pageCount, u.created_at AS createdAt,
           EXISTS (SELECT 1 FROM document_thumbnails t WHERE t.document_id = u.id) AS hasThumbnail
         FROM document_uploads u LEFT JOIN documents d ON d.id = u.id
         WHERE ${SHAREABLE}
         ORDER BY u.created_at DESC`,
      );
      return c.json({
        documents: rows.map((row) => ({
          ...row,
          title: documentTitle(row.filename),
          hasThumbnail: Boolean(row.hasThumbnail),
        })),
      });
    })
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
      const path = pdfPathFor(pdfDir, id);
      const size = upload ? await fileSize(path) : null;
      if (!upload || size === null) return c.json({ error: "Not found" }, 404);
      const body = Readable.toWeb(createReadStream(path)) as unknown as ReadableStream;
      return c.body(body, 200, {
        "Content-Type": "application/pdf",
        "Content-Length": String(size),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(upload.filename)}`,
      });
    })
    .notFound((c) => c.json({ error: "Not found" }, 404))
    .onError((error, c) => {
      console.error("[share]", c.req.method, c.req.path, error);
      return c.json({ error: "Something went wrong." }, 500);
    });
}

/** Uploads a phone may see (alias `u`): not private, and readable. */
const SHAREABLE = "u.is_private = 0 AND u.error IS NULL";

async function fileSize(path: string) {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}

/**
 * The share server: off until `start()`, on every network address (so it's
 * still reachable after this computer joins another network), with a new
 * token each time it starts.
 */
export function createShareServer({
  db,
  pdfDir,
  deviceName,
  addresses = () => lanAddresses(),
}: {
  db: Db;
  pdfDir: string;
  deviceName: string;
  /** For tests: where this computer can be reached. */
  addresses?: () => string[];
}): ShareController {
  let session:
    | { server: Server; sockets: Set<Socket>; port: number; token: string; qr: Map<string, string> }
    | undefined;
  let starting: Promise<void> | undefined;

  async function listen() {
    const token = randomBytes(24).toString("base64url");
    const app = createShareApp({ db, pdfDir, deviceName, token });
    const server = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }));
    const sockets = new Set<Socket>();
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "0.0.0.0", () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    session = { server, sockets, port, token, qr: new Map() };
  }

  async function status(): Promise<ShareStatus> {
    if (!session) return { active: false };
    const { port, token, qr } = session;
    const hosts = addresses();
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
    return { active: true, url, hosts, port, qrSvg, deviceName, sharedCount: shared?.n ?? 0 };
  }

  return {
    async start() {
      if (!session) {
        starting ??= listen().finally(() => (starting = undefined));
        await starting;
      }
      return status();
    },
    async stop() {
      await starting?.catch(() => {});
      const current = session;
      session = undefined;
      if (!current) return;
      for (const socket of current.sockets) socket.destroy();
      await new Promise<void>((resolve) => current.server.close(() => resolve()));
    },
    status,
  };
}
