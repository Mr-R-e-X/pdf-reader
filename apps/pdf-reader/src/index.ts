import { extractPages, openPdf } from "./extract.ts";
import { DEFAULT_POOL_SIZE, runChunk, toSharedBytes } from "./pool.ts";
import { assembleBlocks } from "./layout.ts";
import { renderThumbnail, type PdfThumbnail } from "./thumbnail.ts";
import type { PageBlock, PageFigure, ParsedDocument, ParsedPage, ReadingBlock } from "./types.ts";

export type {
  PageBlock,
  PageFigure,
  TextMark,
  ReadingBlock,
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
export { layoutPage, assembleBlocks } from "./layout.ts";
export { shutdownPool, setParserWorkerUrl, DEFAULT_POOL_SIZE } from "./pool.ts";
export { renderThumbnail, type PdfThumbnail } from "./thumbnail.ts";

export type ParsePdfOptions = {
  /** 1-based page numbers to include. Defaults to all pages. */
  pages?: number[];
  /** Refuse documents with more pages than this (throws `PageLimitError` before parsing). */
  maxPages?: number;
  /**
   * Worker threads used to parse page chunks in parallel.
   * Defaults to `DEFAULT_POOL_SIZE` (CPU cores - 1, max 8).
   * `1` parses sequentially on the calling thread.
   */
  concurrency?: number;
  /** Smallest chunk worth handing to a worker (startup isn't free). Default 4. */
  minPagesPerChunk?: number;
  /**
   * Largest chunk. Smaller chunks spread work more evenly and let
   * `parsePdfChunks` callers save results sooner. Default 16.
   */
  maxPagesPerChunk?: number;
  /** Stop parsing: queued chunks are dropped and the call rejects. */
  signal?: AbortSignal;
};

/** A finished group of pages. `index` is the chunk's position in page order. */
export type ParsedChunk = { index: number; pages: ParsedPage[] };

export type ParsePdfChunksHandlers = {
  /**
   * Called once the PDF is open, before any chunk is delivered. Parsing has
   * already started in the background, so slow work here overlaps with it.
   */
  onStart?: (info: {
    pageCount: number;
    pageNumbers: number[];
    chunkCount: number;
  }) => void | Promise<void>;
  /**
   * Called for each chunk as soon as it is parsed, in completion order (not
   * page order). Calls never overlap: the next one waits for this to resolve,
   * while other chunks keep parsing. Throwing stops the parse.
   */
  onChunk: (chunk: ParsedChunk) => void | Promise<void>;
};

const DEFAULT_MIN_PAGES_PER_CHUNK = 4;
const DEFAULT_MAX_PAGES_PER_CHUNK = 16;

function splitBySize<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * Parse a PDF chunk by chunk, handing each group of pages to `onChunk` as
 * soon as it is ready, so callers can save results while the rest of the
 * document is still being parsed on worker threads.
 */
/** The PDF has more pages than `maxPages` allows. */
export class PageLimitError extends Error {
  override name = "PageLimitError";
  constructor(
    readonly pageCount: number,
    readonly maxPages: number,
  ) {
    super(`This PDF has ${pageCount} pages; the limit is ${maxPages}.`);
  }
}

/**
 * Page count only (no text extraction): a quick check before accepting an
 * upload. Throws like `parsePdfChunks` for invalid or password-protected files.
 */
export async function countPdfPages(data: Uint8Array | ArrayBuffer): Promise<number> {
  const doc = await openPdf(data);
  try {
    return doc.numPages;
  } finally {
    await doc.destroy();
  }
}

export async function parsePdfChunks(
  data: Uint8Array | ArrayBuffer,
  options: ParsePdfOptions,
  handlers: ParsePdfChunksHandlers,
): Promise<{ pageCount: number; chunkCount: number }> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? DEFAULT_POOL_SIZE));
  const minSize = Math.max(1, Math.floor(options.minPagesPerChunk ?? DEFAULT_MIN_PAGES_PER_CHUNK));
  const maxSize = Math.max(
    minSize,
    Math.floor(options.maxPagesPerChunk ?? DEFAULT_MAX_PAGES_PER_CHUNK),
  );
  options.signal?.throwIfAborted();

  // Open once here: validates the PDF (fast failure for invalid/password-
  // protected files) and gives us the page count to plan chunks.
  const doc = await openPdf(bytes);
  let docOpen = true;
  const closeDoc = async () => {
    if (!docOpen) return;
    docOpen = false;
    await doc.destroy();
  };

  // Aborts queued chunks when the caller aborts or anything here fails.
  const controller = new AbortController();
  const onAbort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const pageCount = doc.numPages;
    if (options.maxPages !== undefined && pageCount > options.maxPages) {
      throw new PageLimitError(pageCount, options.maxPages);
    }
    const wanted =
      options.pages && options.pages.length > 0
        ? options.pages.filter((n) => n >= 1 && n <= pageCount)
        : Array.from({ length: pageCount }, (_, i) => i + 1);

    const parallel = concurrency > 1 && wanted.length >= 2 * minSize;

    if (!parallel) {
      const chunks = splitBySize(wanted, maxSize);
      await handlers.onStart?.({ pageCount, pageNumbers: wanted, chunkCount: chunks.length });
      for (const [index, chunk] of chunks.entries()) {
        controller.signal.throwIfAborted();
        await handlers.onChunk({ index, pages: await extractPages(doc, chunk) });
      }
      return { pageCount, chunkCount: chunks.length };
    }

    const size = Math.min(maxSize, Math.max(minSize, Math.ceil(wanted.length / concurrency)));
    const chunks = splitBySize(wanted, size);
    await closeDoc(); // workers open their own copies

    const shared = toSharedBytes(bytes);
    const inflight = new Map<number, Promise<ParsedChunk>>();
    for (const [index, chunk] of chunks.entries()) {
      const job = runChunk(shared, chunk, concurrency, controller.signal).then((pages) => ({
        index,
        pages,
      }));
      job.catch(() => {}); // failures surface via Promise.race below
      inflight.set(index, job);
    }

    await handlers.onStart?.({ pageCount, pageNumbers: wanted, chunkCount: chunks.length });
    while (inflight.size > 0) {
      const chunk = await Promise.race(inflight.values());
      inflight.delete(chunk.index);
      controller.signal.throwIfAborted();
      await handlers.onChunk(chunk);
    }
    return { pageCount, chunkCount: chunks.length };
  } catch (error) {
    controller.abort(error);
    throw error;
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    await closeDoc();
  }
}

/**
 * Parse a PDF into Docling-shaped pages: text runs, words, and lines
 * in top-left PDF-point coordinates.
 *
 * Large documents are split into page chunks parsed on worker threads in
 * parallel; results are returned in page order.
 */
export async function parsePdf(
  data: Uint8Array | ArrayBuffer,
  options: ParsePdfOptions = {},
): Promise<ParsedDocument> {
  const parts: ParsedPage[][] = [];
  const { pageCount } = await parsePdfChunks(data, options, {
    onChunk: ({ index, pages }) => {
      parts[index] = pages;
    },
  });
  return { pageCount, pages: parts.flat() };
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

/**
 * Everything a reader needs from one PDF: reading-ordered blocks, figure
 * PNGs (base64, by "<page>:<index>") and a cover. Plain data, ready to save
 * (see saveParsed in @pdf-reader/local-core) or send as JSON.
 */
export async function parseForReading(
  bytes: Uint8Array,
  options: { concurrency?: number } = {},
): Promise<{
  pageCount: number;
  blocks: ReadingBlock[];
  figures: Record<string, string>;
  thumbnail: PdfThumbnail | null;
}> {
  const pages: Array<{ pageNumber: number; blocks: PageBlock[]; figures: PageFigure[] }> = [];
  const { pageCount } = await parsePdfChunks(
    bytes,
    { concurrency: options.concurrency },
    {
      onChunk: ({ pages: chunk }) => {
        for (const { pageNumber, blocks, figures } of chunk)
          pages.push({ pageNumber, blocks, figures });
      },
    },
  );
  pages.sort((a, b) => a.pageNumber - b.pageNumber);
  // Reflowable text needs every page (running headers, paragraphs across pages).
  const blocks = assembleBlocks(pages);
  const figures = Object.fromEntries(
    pages.flatMap((p) => p.figures.map((f) => [`${p.pageNumber}:${f.index}`, f.png] as const)),
  );
  // Best effort: a first page that won't render keeps the generated cover.
  const thumbnail = await renderThumbnail(bytes).catch(() => null);
  return { pageCount, blocks, figures, thumbnail };
}
