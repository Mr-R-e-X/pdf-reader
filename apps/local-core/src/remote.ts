import { documentTitle } from "@pdf-reader/shared";
import { get, type Db } from "./db.ts";
import { hasContentHash, importStored } from "./import.ts";
import type { Platform } from "./platform.ts";
import { SHARE_PROTOCOL, type SharedDocument } from "./share-app.ts";

/**
 * The other side of the share protocol (share-app.ts): connect to a device
 * that's sharing (from its QR code), list its PDFs, receive the ones picked
 * and send PDFs from here. Transfers run one at a time in the background;
 * the page polls `status()`.
 */
export type RemoteDevice = {
  deviceName: string;
  platform: string;
  /** Optional protocol features, e.g. "upload". */
  accepts: string[];
};

export type Transfer = {
  /** The remote document id (receive) or this library's (send). */
  id: string;
  title: string;
  direction: "receive" | "send";
  state: "queued" | "active" | "done" | "duplicate" | "failed";
  bytesDone: number;
  bytesTotal: number | null;
  error?: string;
  /** Where the PDF is in this library, once received. */
  localId?: string;
};

export type RemoteStatus = {
  device: RemoteDevice | null;
  /** The other device's PDFs, with whether this library has each already. */
  documents: Array<SharedDocument & { have: boolean }>;
  transfers: Transfer[];
};

export type RemoteController = {
  connect(url: string): Promise<RemoteStatus | { error: string }>;
  status(): RemoteStatus;
  receive(ids: string[]): RemoteStatus;
  send(ids: string[]): RemoteStatus;
  /** The other device's cover for one of its PDFs. */
  thumbnail(id: string): Promise<Response | null>;
  disconnect(): void;
};

/** What a share QR code holds, read without URL (React Native's is partial). */
export function parseShareUrl(
  text: string,
): { hosts: string[]; port: number; token: string } | null {
  const match = /^http:\/\/([^/:?#]+):(\d{1,5})\/?\?(.*)$/i.exec(text.trim());
  if (!match) return null;
  const params = new Map<string, string>();
  for (const pair of match[3]!.split("&")) {
    const at = pair.indexOf("=");
    if (at < 0) continue;
    try {
      params.set(pair.slice(0, at), decodeURIComponent(pair.slice(at + 1).replace(/\+/g, " ")));
    } catch {
      return null;
    }
  }
  const token = params.get("token");
  const port = Number(match[2]);
  if (!token || port < 1 || port > 65535) return null;
  const alt = (params.get("alt") ?? "").split(",").map((h) => h.trim());
  const hosts = [match[1]!, ...alt].filter(
    (h, i, all) => /^[\w.-]+$/.test(h) && all.indexOf(h) === i,
  );
  return { hosts, port, token };
}

const CONNECT_TIMEOUT_MS = 5000;
const WRONG_CODE = "That isn't a Margin share code.";
const UNREACHABLE =
  "Couldn't reach that device. Check both are on the same Wi‑Fi (or hotspot) and its share window is open.";

export function createRemote({
  db,
  platform,
  enqueue,
  fetch: fetchFn = (input, init) => fetch(input, init),
}: {
  db: Db;
  platform: Platform;
  enqueue: (id: string) => void;
  /** For tests. */
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
}): RemoteController {
  let session: { base: string; token: string; device: RemoteDevice } | null = null;
  let documents: SharedDocument[] = [];
  let transfers: Transfer[] = [];
  let pumping = false;

  const auth = () => ({ Authorization: `Bearer ${session!.token}` });

  function status(): RemoteStatus {
    return {
      device: session?.device ?? null,
      documents: documents.map((d) => ({ ...d, have: hasContentHash(db, d.contentHash) })),
      transfers: transfers.map((t) => ({ ...t })),
    };
  }

  async function tryHost(host: string, port: number, token: string) {
    const base = `http://${host}:${port}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
    try {
      const res = await fetchFn(`${base}/v1/info`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (res.status === 401) throw new Error("expired");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const info = (await res.json()) as Partial<RemoteDevice> & {
        protocol?: number;
        app?: string;
      };
      if (info.app !== "Margin" || info.protocol !== SHARE_PROTOCOL) throw new Error("not margin");
      return {
        base,
        device: {
          deviceName: info.deviceName || host,
          platform: info.platform || "desktop",
          accepts: Array.isArray(info.accepts) ? info.accepts : [],
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshDocuments() {
    const res = await fetchFn(`${session!.base}/v1/documents`, { headers: auth() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    documents = ((await res.json()) as { documents: SharedDocument[] }).documents;
  }

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      for (
        let t = transfers.find((x) => x.state === "queued");
        t;
        t = transfers.find((x) => x.state === "queued")
      ) {
        t.state = "active";
        try {
          if (!session) throw new Error("Disconnected.");
          if (t.direction === "receive") await receiveOne(t);
          else await sendOne(t);
        } catch (error) {
          t.state = "failed";
          t.error = error instanceof Error && error.message ? error.message : "Transfer failed.";
        }
      }
    } finally {
      pumping = false;
    }
  }

  async function receiveOne(t: Transfer) {
    const doc = documents.find((d) => d.id === t.id);
    if (!doc) throw new Error("It's no longer shared.");
    if (hasContentHash(db, doc.contentHash)) {
      t.state = "duplicate";
      t.bytesDone = t.bytesTotal ?? 0;
      return;
    }
    const localId = platform.randomUUID();
    try {
      await platform.pdfs.download(
        localId,
        `${session!.base}/v1/documents/${encodeURIComponent(doc.id)}/file`,
        auth(),
        (received, total) => {
          t.bytesDone = received;
          if (total) t.bytesTotal = total;
        },
      );
    } catch (error) {
      await platform.pdfs.remove(localId).catch(() => {});
      throw error;
    }
    const result = await importStored({ db, platform, enqueue }, localId, doc.filename);
    if (!result.ok) throw new Error(result.error);
    t.localId = result.id;
    t.state = result.duplicate ? "duplicate" : "done";
  }

  async function sendOne(t: Transfer) {
    if (!session!.device.accepts.includes("upload")) {
      throw new Error(`${session!.device.deviceName} can't receive files. Update Margin there.`);
    }
    const upload = get<{ filename: string }>(
      db,
      "SELECT filename FROM document_uploads WHERE id = ?",
      t.id,
    );
    if (!upload) throw new Error("It's no longer in your library.");
    const res = await platform.pdfs.upload(t.id, `${session!.base}/v1/documents`, {
      ...auth(),
      "Content-Type": "application/pdf",
      "X-Filename": encodeURIComponent(upload.filename),
    });
    if (res.status === 401) throw new Error("The share was closed on the other device.");
    if (res.status >= 400) {
      let message = `Failed (HTTP ${res.status}).`;
      try {
        message = (JSON.parse(res.body) as { error?: string }).error ?? message;
      } catch {
        // keep the generic message
      }
      throw new Error(message);
    }
    t.bytesDone = t.bytesTotal ?? 0;
    let duplicate = false;
    try {
      duplicate = Boolean((JSON.parse(res.body) as { duplicate?: boolean }).duplicate);
    } catch {
      // an answer without a body is still a success
    }
    t.state = duplicate ? "duplicate" : "done";
  }

  return {
    async connect(url) {
      const parsed = parseShareUrl(url);
      if (!parsed || !parsed.hosts.length) return { error: WRONG_CODE };
      const attempts = parsed.hosts.map((host) => tryHost(host, parsed.port, parsed.token));
      let found: Awaited<ReturnType<typeof tryHost>>;
      try {
        found = await Promise.any(attempts);
      } catch (error) {
        const reasons = error instanceof AggregateError ? error.errors : [error];
        const expired = reasons.some((r) => r instanceof Error && r.message === "expired");
        return {
          error: expired
            ? "That code has expired. Open the share window again and rescan."
            : UNREACHABLE,
        };
      }
      session = { base: found.base, token: parsed.token, device: found.device };
      transfers = [];
      try {
        await refreshDocuments();
      } catch {
        documents = [];
        return { error: UNREACHABLE };
      }
      return status();
    },
    status,
    receive(ids) {
      if (!session) return status();
      for (const id of ids) {
        const doc = documents.find((d) => d.id === id);
        if (
          !doc ||
          transfers.some((t) => t.id === id && t.direction === "receive" && t.state !== "failed")
        ) {
          continue;
        }
        transfers = transfers.filter((t) => !(t.id === id && t.direction === "receive"));
        transfers.push({
          id,
          title: doc.title,
          direction: "receive",
          state: "queued",
          bytesDone: 0,
          bytesTotal: doc.sizeBytes,
        });
      }
      void pump();
      return status();
    },
    send(ids) {
      if (!session) return status();
      for (const id of ids) {
        const upload = get<{ filename: string; size: number }>(
          db,
          "SELECT filename, size_bytes AS size FROM document_uploads WHERE id = ?",
          id,
        );
        if (
          !upload ||
          transfers.some((t) => t.id === id && t.direction === "send" && t.state !== "failed")
        ) {
          continue;
        }
        transfers = transfers.filter((t) => !(t.id === id && t.direction === "send"));
        transfers.push({
          id,
          title: documentTitle(upload.filename),
          direction: "send",
          state: "queued",
          bytesDone: 0,
          bytesTotal: upload.size,
        });
      }
      void pump();
      return status();
    },
    async thumbnail(id) {
      if (!session) return null;
      const res = await fetchFn(
        `${session.base}/v1/documents/${encodeURIComponent(id)}/thumbnail`,
        { headers: auth() },
      );
      if (!res.ok) return null;
      return new Response(new Uint8Array(await res.arrayBuffer()), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600" },
      });
    },
    disconnect() {
      session = null;
      documents = [];
      transfers = transfers.filter((t) => t.state === "active");
    },
  };
}
