import { openPdf } from "./extract.ts";
import type { PdfjsPage } from "./pdfjs.ts";

export type PdfThumbnail = {
  /** JPEG bytes. */
  jpeg: Uint8Array;
  width: number;
  height: number;
};

/**
 * Render the first page as a small JPEG for library covers. Width is in
 * pixels; ~360px covers a 180px tile at 2× density.
 */
export async function renderThumbnail(
  data: Uint8Array | ArrayBuffer,
  { width = 360, quality = 82 }: { width?: number; quality?: number } = {},
): Promise<PdfThumbnail> {
  const { createCanvas } = await import("@napi-rs/canvas");
  // pdf.js rejects Node Buffers; hand it a plain Uint8Array view.
  const bytes =
    data instanceof Uint8Array
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : data;
  const doc = await openPdf(bytes);
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // @napi-rs/canvas implements the canvas API pdf.js draws with.
    await page.render({ canvasContext: ctx, canvas, viewport } as unknown as Parameters<
      PdfjsPage["render"]
    >[0]).promise;
    const jpeg = await canvas.encode("jpeg", quality);
    return { jpeg: new Uint8Array(jpeg), width: canvas.width, height: canvas.height };
  } finally {
    await doc.destroy();
  }
}
