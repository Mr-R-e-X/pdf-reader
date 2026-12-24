/**
 * pdf.js for a browser (the phone app's parser page, see apps/mobile/parser):
 * the stand-in for ../pdfjs.ts that `browserParserPlugin` swaps in. Parsing
 * runs in web workers, which have no `document`, so canvases are
 * OffscreenCanvas and SVG filters are skipped.
 */
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

// Copied next to the bundle by the build (apps/mobile/scripts/build-parser.ts).
const base = new URL("./", import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.mjs`;

class OffscreenCanvasFactory {
  constructor(_options?: unknown) {}
  create(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error("Invalid canvas size");
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext("2d", { willReadFrequently: true }) };
  }
  reset(target: { canvas: OffscreenCanvas | null }, width: number, height: number) {
    if (!target.canvas) throw new Error("Canvas is not specified");
    target.canvas.width = width;
    target.canvas.height = height;
  }
  destroy(target: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (target.canvas) target.canvas.width = target.canvas.height = 0;
    target.canvas = null;
    target.context = null;
  }
}

/** Transfer maps and high-contrast filters need SVG in a document; draw without them. */
class NoFilterFactory {
  constructor(_options?: unknown) {}
  addFilter() {
    return "none";
  }
  addHCMFilter() {
    return "none";
  }
  addAlphaFilter() {
    return "none";
  }
  addLuminosityFilter() {
    return "none";
  }
  addHighlightHCMFilter() {
    return "none";
  }
  destroy() {}
}

export { pdfjs };

export const pdfjsOptions: Record<string, unknown> = {
  CanvasFactory: OffscreenCanvasFactory,
  FilterFactory: NoFilterFactory,
  isOffscreenCanvasSupported: true,
  standardFontDataUrl: `${base}standard_fonts/`,
  cMapUrl: `${base}cmaps/`,
  cMapPacked: true,
};

export type PdfjsDocument = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
export type PdfjsPage = Awaited<ReturnType<PdfjsDocument["getPage"]>>;
