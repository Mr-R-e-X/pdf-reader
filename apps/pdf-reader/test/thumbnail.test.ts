import { describe, expect, test } from "bun:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { renderThumbnail } from "../src/index.ts";

async function twoPagePdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([612, 792]).drawText("Cover page", { x: 72, y: 720, size: 24, font });
  pdf.addPage([612, 792]).drawText("Second page", { x: 72, y: 720, size: 24, font });
  return pdf.save();
}

describe("renderThumbnail", () => {
  test("renders page 1 as a JPEG at the requested width, keeping the aspect ratio", async () => {
    const thumb = await renderThumbnail(await twoPagePdf(), { width: 300 });
    expect(thumb.width).toBe(300);
    expect(thumb.height).toBe(Math.ceil((792 / 612) * 300));
    // JPEG magic bytes.
    expect([...thumb.jpeg.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });

  test("accepts a Node Buffer", async () => {
    const thumb = await renderThumbnail(Buffer.from(await twoPagePdf()));
    expect(thumb.width).toBe(360);
    expect(thumb.jpeg.byteLength).toBeGreaterThan(0);
  });
});
