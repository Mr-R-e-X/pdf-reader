/**
 * What the library needs from the device it runs on. Desktop implements it
 * with Node (apps/desktop/src/core/node-platform.ts), the phone with Expo
 * modules (apps/mobile/src/platform).
 */
export type Platform = {
  /** A new random UUID (v4). */
  randomUUID(): string;
  /** SHA-256 of `bytes`, as lowercase hex. */
  sha256(bytes: Uint8Array): Promise<string>;
  /** `bytes` cryptographically random bytes. */
  randomBytes(size: number): Uint8Array;
  /** Where the original PDFs live, one per upload id. */
  pdfs: PdfStore;
};

export type PdfStore = {
  write(id: string, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<Uint8Array | null>;
  /** Size in bytes; null when there's no file for `id`. */
  size(id: string): Promise<number | null>;
  remove(id: string): Promise<void>;
  /**
   * The PDF as an HTTP response body. Desktop streams the file; the phone
   * answers with a marker its HTTP server swaps for the file (see
   * apps/mobile/src/server/http.ts), so large files never pass through JS.
   */
  response(id: string, headers: Record<string, string>): Promise<Response | null>;
  /**
   * Download `url` into the store as `id`, reporting bytes received.
   * Throws on a non-2xx answer.
   */
  download(
    id: string,
    url: string,
    headers: Record<string, string>,
    onProgress?: (received: number, total: number | null) => void,
  ): Promise<number>;
  /**
   * POST the PDF as the raw request body to `url`; resolves with the status
   * and the response text.
   */
  upload(
    id: string,
    url: string,
    headers: Record<string, string>,
  ): Promise<{ status: number; body: string }>;
};
