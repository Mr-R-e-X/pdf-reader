import { parseFontStyle } from "./fonts.ts";
import { textItemGeometry, type Transform } from "./geometry.ts";
import { pdfjs, pdfjsOptions, type PdfjsDocument, type PdfjsPage } from "./pdfjs.ts";
import type { ParsedPage, TextDirection, TextRun } from "./types.ts";
import { clusterWords, clusterLines } from "./cluster.ts";
import { findFigureRegions, renderRegions } from "./figures.ts";
import { layoutPage } from "./layout.ts";

function mapDirection(dir: string | undefined): TextDirection {
  if (dir === "rtl") return "rtl";
  if (dir === "ttb") return "ttb";
  return "ltr";
}

function sanitizeText(text: string): string {
  return text.replaceAll("\u0000", "\uFFFD");
}

type TextItem = {
  str: string;
  dir: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL: boolean;
};

function isTextItem(item: unknown): item is TextItem {
  return (
    typeof item === "object" &&
    item !== null &&
    "str" in item &&
    typeof (item as TextItem).str === "string" &&
    "transform" in item
  );
}

async function resolveFontName(
  page: PdfjsPage,
  fontKey: string,
  cache: Map<string, string>,
): Promise<string> {
  const hit = cache.get(fontKey);
  if (hit !== undefined) return hit;

  try {
    // Ensure commonObjs is populated.
    await page.getOperatorList();
    const font = page.commonObjs.get(fontKey) as { name?: string } | undefined;
    const name = font?.name?.trim() || fontKey;
    cache.set(fontKey, name);
    return name;
  } catch {
    cache.set(fontKey, fontKey);
    return fontKey;
  }
}

export async function extractPageRuns(
  page: PdfjsPage,
  pageNumber: number,
): Promise<{
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
  runs: TextRun[];
}> {
  const viewport = page.getViewport({ scale: 1 });
  const viewportTransform = viewport.transform as unknown as Transform;
  const textContent = await page.getTextContent();
  const fontCache = new Map<string, string>();

  // Warm commonObjs once so subsequent font lookups are cheap.
  try {
    await page.getOperatorList();
  } catch {
    // Font resolution falls back to the internal key.
  }

  const styles = textContent.styles as Record<
    string,
    { ascent?: number; descent?: number; vertical?: boolean; fontFamily?: string }
  >;

  const runs: TextRun[] = [];

  for (const raw of textContent.items) {
    if (!isTextItem(raw)) continue;
    const text = sanitizeText(raw.str);
    if (!text) continue;

    const fontKey = raw.fontName;
    const style = styles[fontKey];
    const ascent = style?.ascent ?? 0.8;
    const descent = style?.descent ?? -0.2;

    const geom = textItemGeometry({
      itemTransform: raw.transform as unknown as Transform,
      viewportTransform,
      width: raw.width,
      ascent,
      descent,
    });

    const originalName = await resolveFontName(page, fontKey, fontCache);
    const parsed = parseFontStyle(originalName);

    runs.push({
      text,
      quad: geom.quad,
      bbox: geom.bbox,
      baseline: geom.baseline,
      fontName: originalName,
      fontSize: geom.fontSize,
      weight: parsed.weight,
      italic: parsed.italic,
      styleKnown: parsed.known,
      direction: mapDirection(raw.dir),
      angleDeg: geom.angleDeg,
      hasEol: Boolean(raw.hasEOL),
    });
  }

  return {
    pageNumber,
    width: viewport.width,
    height: viewport.height,
    rotation: page.rotate,
    runs,
  };
}

export async function extractPage(page: PdfjsPage, pageNumber: number): Promise<ParsedPage> {
  const base = await extractPageRuns(page, pageNumber);
  const words = clusterWords(base.runs);
  const lines = clusterLines(base.runs);
  const regions = await findFigureRegions(page, base.runs);
  const figures = await renderRegions(page, regions);
  const blocks = layoutPage(
    { width: base.width, height: base.height, runs: base.runs, lines },
    figures,
  );
  return { ...base, words, lines, blocks, figures };
}

/** Extract the given 1-based pages from an open document, in order. */
export async function extractPages(
  doc: PdfjsDocument,
  pageNumbers: number[],
): Promise<ParsedPage[]> {
  const pages: ParsedPage[] = [];
  for (const pageNumber of pageNumbers) {
    const page = await doc.getPage(pageNumber);
    try {
      pages.push(await extractPage(page, pageNumber));
    } finally {
      page.cleanup();
    }
  }
  return pages;
}

export async function openPdf(data: Uint8Array | ArrayBuffer): Promise<PdfjsDocument> {
  // Copy: pdf.js transfers the ArrayBuffer into its (fake) worker and detaches
  // the caller's buffer, so reusing the same Uint8Array on a second open throws
  // DataCloneError.
  // `new Uint8Array(view)` copies into a plain Uint8Array: pdf.js refuses
  // Node Buffers, and Buffer#slice would keep it a Buffer.
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data.slice(0));

  const loadingTask = pdfjs.getDocument({
    data: bytes,
    // Bun-friendly: no eval; fake worker uses workerSrc from pdfjs.ts.
    isEvalSupported: false,
    useSystemFonts: true,
    disableFontFace: true,
    // Browser only (see browser/pdfjs.ts): canvases and fonts for a worker.
    ...pdfjsOptions,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  return loadingTask.promise;
}
