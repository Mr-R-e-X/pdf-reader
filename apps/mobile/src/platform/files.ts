import type { Platform, PdfStore } from "@pdf-reader/local-core";
import * as Crypto from "expo-crypto";
import { Directory, File, Paths, UploadType } from "expo-file-system";
import { FILE_HEADER } from "../server/web";

/** Where the PDFs live: app storage, removed with the app. */
export const pdfDir = new Directory(Paths.document, "pdfs");

export function pdfFile(id: string) {
  return new File(pdfDir, `${id}.pdf`);
}

function ensureDir() {
  if (!pdfDir.exists) pdfDir.create({ intermediates: true, idempotent: true });
}

const pdfs: PdfStore = {
  async write(id, bytes) {
    ensureDir();
    const file = pdfFile(id);
    if (!file.exists) file.create();
    await file.write(bytes);
  },
  async read(id) {
    const file = pdfFile(id);
    return file.exists ? new Uint8Array(await file.bytes()) : null;
  },
  async size(id) {
    const file = pdfFile(id);
    return file.exists ? file.size : null;
  },
  async remove(id) {
    const file = pdfFile(id);
    if (file.exists) file.delete();
  },
  async response(id, headers) {
    const file = pdfFile(id);
    if (!file.exists) return null;
    // The HTTP server streams the file itself (see server/http.ts).
    return new Response(null, {
      status: 200,
      headers: { ...headers, "Content-Length": String(file.size), [FILE_HEADER]: file.uri },
    });
  },
  async download(id, url, headers, onProgress) {
    ensureDir();
    const target = pdfFile(id);
    if (target.exists) target.delete();
    const file = await File.downloadFileAsync(url, target, {
      headers,
      idempotent: true,
      onProgress: ({ bytesWritten, totalBytes }) =>
        onProgress?.(bytesWritten, totalBytes > 0 ? totalBytes : null),
    });
    return file.size;
  },
  async upload(id, url, headers) {
    const result = await pdfFile(id).upload(url, {
      httpMethod: "POST",
      uploadType: UploadType.BINARY_CONTENT,
      headers,
      mimeType: "application/pdf",
    });
    return { status: result.status, body: result.body };
  },
};

/** The library's platform on the phone. */
export const platform: Platform = {
  randomUUID: () => Crypto.randomUUID(),
  randomBytes: (n) => Crypto.getRandomBytes(n),
  async sha256(bytes) {
    const digest = await Crypto.digest(
      Crypto.CryptoDigestAlgorithm.SHA256,
      bytes as Uint8Array<ArrayBuffer>,
    );
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  },
  pdfs,
};
