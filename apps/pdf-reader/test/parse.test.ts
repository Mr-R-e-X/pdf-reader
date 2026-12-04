import { describe, expect, test } from "bun:test";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { parsePdf, parsePdfPage } from "../src/index.ts";
import { clusterLines } from "../src/cluster.ts";
import type { TextRun } from "../src/types.ts";

async function makeFixture(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const page = pdf.addPage([612, 792]);
  page.drawText("Hello world", { x: 72, y: 720, size: 18, font: helvetica });
  page.drawText("Bold title", { x: 72, y: 680, size: 24, font: bold });
  page.drawText("Second line of body text", {
    x: 72,
    y: 640,
    size: 14,
    font: helvetica,
  });

  // Wide horizontal gap on the same baseline → two lines for clustering.
  page.drawText("LeftCol", { x: 72, y: 500, size: 12, font: helvetica });
  page.drawText("RightCol", { x: 400, y: 500, size: 12, font: helvetica });

  // Rotated page (90°).
  const rotated = pdf.addPage([612, 792]);
  rotated.setRotation(degrees(90));
  rotated.drawText("Rotated", { x: 72, y: 400, size: 16, font: helvetica });

  return pdf.save();
}

describe("parsePdf", () => {
  test("extracts text, fonts, lines, and top-left order", async () => {
    const bytes = await makeFixture();
    const page = await parsePdfPage(bytes, 1);

    expect(page.width).toBe(612);
    expect(page.height).toBe(792);
    expect(page.runs.length).toBeGreaterThanOrEqual(3);

    const hello = page.runs.find((r) => r.text.includes("Hello"));
    expect(hello).toBeDefined();
    expect(hello!.fontName).toContain("Helvetica");
    expect(hello!.fontSize).toBeCloseTo(18, 0);
    expect(hello!.weight).toBe(400);

    const boldRun = page.runs.find((r) => r.text.includes("Bold"));
    expect(boldRun).toBeDefined();
    expect(boldRun!.fontName).toMatch(/Bold/i);
    expect(boldRun!.weight).toBe(700);
    expect(boldRun!.styleKnown).toBe(true);

    expect(page.lines.length).toBeGreaterThanOrEqual(3);
    const lineTexts = page.lines.map((l) => l.text);
    expect(lineTexts.some((t) => t.includes("Hello"))).toBe(true);
    expect(lineTexts.some((t) => t.includes("Bold"))).toBe(true);
    expect(lineTexts.some((t) => t.includes("Second line"))).toBe(true);

    const first = page.lines.find((l) => l.text.includes("Hello"))!;
    const second = page.lines.find((l) => l.text.includes("Bold"))!;
    expect(second.bbox.top).toBeGreaterThan(first.bbox.top);
  });

  test("wide horizontal gap produces separate lines", async () => {
    const bytes = await makeFixture();
    const page = await parsePdfPage(bytes, 1);
    const left = page.lines.filter((l) => l.text.includes("LeftCol"));
    const right = page.lines.filter((l) => l.text.includes("RightCol"));
    expect(left.length).toBe(1);
    expect(right.length).toBe(1);
    // Not merged into one line.
    expect(page.lines.some((l) => l.text.includes("LeftCol") && l.text.includes("RightCol"))).toBe(
      false,
    );
  });

  test("rotated page swaps display width/height via viewport", async () => {
    const bytes = await makeFixture();
    const page = await parsePdfPage(bytes, 2);
    expect(page.rotation).toBe(90);
    // pdf.js viewport at scale 1 for a 90°-rotated 612×792 page is 792×612.
    expect(page.width).toBe(792);
    expect(page.height).toBe(612);
    expect(page.runs.some((r) => r.text.includes("Rotated"))).toBe(true);
  });

  test("parsePdf returns all pages", async () => {
    const bytes = await makeFixture();
    const doc = await parsePdf(bytes);
    expect(doc.pageCount).toBe(2);
    expect(doc.pages).toHaveLength(2);
  });

  test("reuses the same Uint8Array across opens", async () => {
    const bytes = await makeFixture();
    await parsePdf(bytes, { pages: [1] });
    const page = await parsePdfPage(bytes, 1);
    expect(page.lines.length).toBeGreaterThan(0);
  });
});

describe("clusterLines gap rule", () => {
  test("synthetic wide gap splits lines", () => {
    const mk = (text: string, x: number): TextRun => ({
      text,
      quad: [
        { x, y: 20 },
        { x: x + text.length * 7, y: 20 },
        { x: x + text.length * 7, y: 8 },
        { x, y: 8 },
      ],
      bbox: { left: x, top: 8, right: x + text.length * 7, bottom: 20 },
      baseline: { x, y: 18 },
      fontName: "Helvetica",
      fontSize: 12,
      weight: 400,
      italic: false,
      styleKnown: false,
      direction: "ltr",
      angleDeg: 0,
      hasEol: false,
    });

    const lines = clusterLines([mk("AAAA", 10), mk("BBBB", 400)]);
    expect(lines).toHaveLength(2);
  });
});
