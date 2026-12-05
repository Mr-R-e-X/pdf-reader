import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { countPdfPages, PageLimitError, parsePdfChunks } from "../src/index.ts";

async function blankPdf(pages: number) {
  const pdf = await PDFDocument.create();
  for (let n = 0; n < pages; n++) pdf.addPage([612, 792]);
  return pdf.save();
}

describe("page limits", () => {
  test("countPdfPages reads the page count", async () => {
    expect(await countPdfPages(await blankPdf(7))).toBe(7);
  });

  test("countPdfPages rejects a file that isn't a PDF", async () => {
    await expect(countPdfPages(new TextEncoder().encode("not a pdf"))).rejects.toThrow();
  });

  test("parsePdfChunks refuses documents over maxPages before parsing", async () => {
    let chunks = 0;
    const parse = parsePdfChunks(
      await blankPdf(6),
      { maxPages: 5, concurrency: 1 },
      { onChunk: () => void chunks++ },
    );
    await expect(parse).rejects.toBeInstanceOf(PageLimitError);
    await expect(parse).rejects.toMatchObject({ pageCount: 6, maxPages: 5 });
    expect(chunks).toBe(0);
  });

  test("a document at the limit parses", async () => {
    const result = await parsePdfChunks(
      await blankPdf(5),
      { maxPages: 5, concurrency: 1 },
      { onChunk: () => {} },
    );
    expect(result.pageCount).toBe(5);
  });
});

test("countPdfPages accepts a Node Buffer", async () => {
  expect(await countPdfPages(Buffer.from(await blankPdf(3)))).toBe(3);
});
