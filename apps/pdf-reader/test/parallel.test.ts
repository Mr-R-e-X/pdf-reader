import { afterAll, describe, expect, test } from "bun:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { parsePdf, parsePdfChunks, shutdownPool, type ParsedChunk } from "../src/index.ts";

const PAGE_COUNT = 40;

async function makeLongPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let n = 1; n <= PAGE_COUNT; n++) {
    const page = pdf.addPage([612, 792]);
    page.drawText(`Page ${n} heading`, { x: 72, y: 720, size: 20, font: bold });
    for (let line = 0; line < 20; line++) {
      page.drawText(`Body line ${line} on page ${n} with some words`, {
        x: 72,
        y: 680 - line * 24,
        size: 12,
        font,
      });
    }
  }
  return pdf.save();
}

const bytesPromise = makeLongPdf();

afterAll(() => shutdownPool());

describe("parallel parsePdf", () => {
  test("matches sequential output exactly, in page order", async () => {
    const bytes = await bytesPromise;
    const sequential = await parsePdf(bytes, { concurrency: 1 });
    const parallel = await parsePdf(bytes, { concurrency: 4 });

    expect(parallel.pageCount).toBe(PAGE_COUNT);
    expect(parallel.pages.map((p) => p.pageNumber)).toEqual(
      Array.from({ length: PAGE_COUNT }, (_, i) => i + 1),
    );
    expect(parallel).toEqual(sequential);
    expect(parallel.pages[12]!.lines[0]!.text).toContain("Page 13 heading");
  });

  test("respects a pages subset in parallel mode", async () => {
    const bytes = await bytesPromise;
    const wanted = [3, 4, 5, 6, 7, 8, 9, 10, 30, 31];
    const doc = await parsePdf(bytes, { pages: wanted, concurrency: 4, minPagesPerChunk: 2 });
    expect(doc.pages.map((p) => p.pageNumber)).toEqual(wanted);
  });

  test("does not detach the caller's buffer", async () => {
    const bytes = await bytesPromise;
    await parsePdf(bytes, { concurrency: 4 });
    expect(bytes.byteLength).toBeGreaterThan(0);
    const again = await parsePdf(bytes, { concurrency: 4 });
    expect(again.pages).toHaveLength(PAGE_COUNT);
  });

  test("handles concurrent documents on the shared pool", async () => {
    const bytes = await bytesPromise;
    const docs = await Promise.all([1, 2, 3].map(() => parsePdf(bytes, { concurrency: 8 })));
    for (const doc of docs) expect(doc.pages).toHaveLength(PAGE_COUNT);
  });

  test("concurrency above the default pool size still parses everything", async () => {
    const bytes = await bytesPromise;
    const doc = await parsePdf(bytes, { concurrency: 10, minPagesPerChunk: 2 });
    expect(doc.pages.map((p) => p.pageNumber)).toEqual(
      Array.from({ length: PAGE_COUNT }, (_, i) => i + 1),
    );
  });

  test("invalid PDFs still fail with pdf.js error names", async () => {
    const garbage = new TextEncoder().encode("not a pdf at all ".repeat(100));
    const error = await parsePdf(garbage, { concurrency: 4 }).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(["InvalidPDFException", "FormatError"]).toContain(error.name);
  });
});

describe("parsePdfChunks", () => {
  const allPages = Array.from({ length: PAGE_COUNT }, (_, i) => i + 1);

  for (const concurrency of [1, 4]) {
    test(`delivers every page once, onStart first, never overlapping (concurrency ${concurrency})`, async () => {
      const bytes = await bytesPromise;
      const events: string[] = [];
      const chunks: ParsedChunk[] = [];
      let active = 0;
      let maxActive = 0;

      const result = await parsePdfChunks(
        bytes,
        { concurrency, maxPagesPerChunk: 8 },
        {
          onStart: async ({ pageCount, pageNumbers, chunkCount }) => {
            events.push("start");
            expect(pageCount).toBe(PAGE_COUNT);
            expect(pageNumbers).toEqual(allPages);
            expect(chunkCount).toBe(PAGE_COUNT / 8);
          },
          onChunk: async (chunk) => {
            events.push("chunk");
            active++;
            maxActive = Math.max(maxActive, active);
            await Bun.sleep(5); // simulate a DB insert
            chunks.push(chunk);
            active--;
          },
        },
      );

      expect(result).toEqual({ pageCount: PAGE_COUNT, chunkCount: PAGE_COUNT / 8 });
      expect(events[0]).toBe("start");
      expect(maxActive).toBe(1);
      for (const chunk of chunks) expect(chunk.pages.length).toBeLessThanOrEqual(8);
      const seen = chunks.flatMap((c) => c.pages.map((p) => p.pageNumber)).sort((a, b) => a - b);
      expect(seen).toEqual(allPages);
    });
  }

  test("a failing onChunk rejects the parse and the pool keeps working", async () => {
    const bytes = await bytesPromise;
    let calls = 0;
    const error = await parsePdfChunks(
      bytes,
      { concurrency: 2, minPagesPerChunk: 1, maxPagesPerChunk: 2 },
      {
        onChunk: () => {
          calls++;
          throw new Error("insert failed");
        },
      },
    ).catch((e) => e);
    expect(error.message).toBe("insert failed");
    expect(calls).toBe(1);

    const doc = await parsePdf(bytes, { concurrency: 4 });
    expect(doc.pages).toHaveLength(PAGE_COUNT);
  });

  test("a failing onStart rejects before any chunk is delivered", async () => {
    const bytes = await bytesPromise;
    let chunkCalls = 0;
    const error = await parsePdfChunks(
      bytes,
      { concurrency: 4 },
      {
        onStart: () => {
          throw new Error("document insert failed");
        },
        onChunk: () => {
          chunkCalls++;
        },
      },
    ).catch((e) => e);
    expect(error.message).toBe("document insert failed");
    expect(chunkCalls).toBe(0);
  });

  test("an aborted signal stops the parse", async () => {
    const bytes = await bytesPromise;
    const controller = new AbortController();
    let calls = 0;
    const error = await parsePdfChunks(
      bytes,
      { concurrency: 2, minPagesPerChunk: 1, maxPagesPerChunk: 2, signal: controller.signal },
      {
        onChunk: () => {
          calls++;
          controller.abort(new Error("cancelled"));
        },
      },
    ).catch((e) => e);
    expect(error.message).toBe("cancelled");
    expect(calls).toBe(1);
  });
});
