import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Platform } from "@pdf-reader/local-core";

/** Path to an upload's original PDF. */
export function pdfPathFor(pdfDir: string, id: string) {
  return join(pdfDir, `${id}.pdf`);
}

/** The library's platform on a computer: Node crypto and files in `pdfDir`. */
export function createNodePlatform(pdfDir: string): Platform {
  const path = (id: string) => pdfPathFor(pdfDir, id);
  const size = async (id: string) => {
    try {
      const info = await stat(path(id));
      return info.isFile() ? info.size : null;
    } catch {
      return null;
    }
  };
  return {
    randomUUID,
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
    async sha256(bytes) {
      return createHash("sha256").update(bytes).digest("hex");
    },
    pdfs: {
      async write(id, bytes) {
        await mkdir(pdfDir, { recursive: true });
        await writeFile(path(id), bytes);
      },
      async read(id) {
        try {
          return new Uint8Array(await readFile(path(id)));
        } catch {
          return null;
        }
      },
      size,
      async remove(id) {
        await rm(path(id), { force: true });
      },
      async response(id, headers) {
        const bytes = await size(id);
        if (bytes === null) return null;
        const body = Readable.toWeb(createReadStream(path(id))) as unknown as ReadableStream;
        return new Response(body, {
          status: 200,
          headers: { ...headers, "Content-Length": String(bytes) },
        });
      },
      async download(id, url, headers, onProgress) {
        const res = await fetch(url, { headers });
        if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`);
        const total = Number(res.headers.get("content-length")) || null;
        let received = 0;
        await mkdir(pdfDir, { recursive: true });
        const counter = new Transform({
          transform(chunk: Buffer, _encoding, done) {
            received += chunk.length;
            onProgress?.(received, total);
            done(null, chunk);
          },
        });
        await pipeline(
          Readable.fromWeb(res.body as unknown as Parameters<typeof Readable.fromWeb>[0]),
          counter,
          createWriteStream(path(id)),
        );
        return received;
      },
      async upload(id, url, headers) {
        const bytes = await readFile(path(id));
        const res = await fetch(url, { method: "POST", headers, body: bytes });
        return { status: res.status, body: await res.text() };
      },
    },
  };
}
