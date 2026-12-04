import { extractPage, openPdf } from "./extract.ts";
import type { ParsedDocument, ParsedPage } from "./types.ts";

export type {
  BBox,
  Baseline,
  FontStyle,
  ParsedDocument,
  ParsedPage,
  Point,
  Quad,
  TextCell,
  TextDirection,
  TextRun,
} from "./types.ts";

export { parseFontStyle, weightClass, REGULAR_WEIGHT } from "./fonts.ts";
export {
  textItemGeometry,
  bboxFromQuad,
  multiplyTransforms,
  applyTransform,
  isHorizontal,
  normalizeAngle,
} from "./geometry.ts";
export { clusterWords, clusterLines } from "./cluster.ts";

export type ParsePdfOptions = {
  /** 1-based page numbers to include. Defaults to all pages. */
  pages?: number[];
};

/**
 * Parse a PDF into Docling-shaped pages: text runs, words, and lines
 * in top-left PDF-point coordinates.
 */
export async function parsePdf(
  data: Uint8Array | ArrayBuffer,
  options: ParsePdfOptions = {},
): Promise<ParsedDocument> {
  const doc = await openPdf(data);
  try {
    const pageCount = doc.numPages;
    const wanted =
      options.pages && options.pages.length > 0
        ? options.pages.filter((n) => n >= 1 && n <= pageCount)
        : Array.from({ length: pageCount }, (_, i) => i + 1);

    const pages: ParsedPage[] = [];
    for (const pageNumber of wanted) {
      const page = await doc.getPage(pageNumber);
      try {
        pages.push(await extractPage(page, pageNumber));
      } finally {
        page.cleanup();
      }
    }

    return { pageCount, pages };
  } finally {
    await doc.destroy();
  }
}

/** Parse a single page (1-based). */
export async function parsePdfPage(
  data: Uint8Array | ArrayBuffer,
  pageNumber: number,
): Promise<ParsedPage> {
  const result = await parsePdf(data, { pages: [pageNumber] });
  const page = result.pages[0];
  if (!page) {
    throw new Error(`Page ${pageNumber} not found (document has ${result.pageCount} pages)`);
  }
  return page;
}
