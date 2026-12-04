import { PDFDocument, StandardFonts } from "pdf-lib";
import { parsePdf } from "../src/index.ts";

const pdf = await PDFDocument.create();
const page = pdf.addPage([612, 792]);
const font = await pdf.embedFont(StandardFonts.Helvetica);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
page.drawText("Hello world", { x: 72, y: 720, size: 18, font });
page.drawText("Bold title", { x: 72, y: 680, size: 24, font: bold });
page.drawText("Second line of body text", { x: 72, y: 640, size: 14, font });

const bytes = await pdf.save();
const doc = await parsePdf(bytes);

console.log(
  JSON.stringify(
    {
      pageCount: doc.pageCount,
      page: {
        width: doc.pages[0]?.width,
        height: doc.pages[0]?.height,
        runCount: doc.pages[0]?.runs.length,
        wordCount: doc.pages[0]?.words.length,
        lineCount: doc.pages[0]?.lines.length,
        runs: doc.pages[0]?.runs.map((r) => ({
          text: r.text,
          fontName: r.fontName,
          fontSize: Math.round(r.fontSize * 10) / 10,
          weight: r.weight,
          italic: r.italic,
          bbox: {
            left: Math.round(r.bbox.left),
            top: Math.round(r.bbox.top),
            right: Math.round(r.bbox.right),
            bottom: Math.round(r.bbox.bottom),
          },
        })),
        lines: doc.pages[0]?.lines.map((l) => l.text),
      },
    },
    null,
    2,
  ),
);
