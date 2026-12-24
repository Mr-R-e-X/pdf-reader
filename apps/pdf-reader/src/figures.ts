import { bytesToBase64 } from "./base64.ts";
import { applyTransform, multiplyTransforms, unionBBox, type Transform } from "./geometry.ts";
import { pdfjs, type PdfjsPage } from "./pdfjs.ts";
import type { BBox, PageFigure } from "./types.ts";

/** Figures are rendered at this many pixels per PDF point (2 = crisp on retina). */
const RENDER_SCALE = 2;
/** Small figures (narrower than this, in PDF points) render sharper, so the reader can enlarge them. */
const SMALL_FIGURE_WIDTH = 300;
const SMALL_FIGURE_SCALE = 4;
const PAD = 4;
/** Icons marking tips and warnings are at most this big (PDF points). */
const ICON_SIZE = 80;
/** Characters on one line that make it a sentence rather than a label. */
const PROSE_LENGTH = 40;

type Graphic = BBox & { image: boolean };

const CAPTION_START = /^(?:figure|fig\.|table|listing|chart|exhibit)\s*[\dIVX]/i;
const IDENTITY: Transform = [1, 0, 0, 1, 0, 0];
const PAINT_PATH = new Set<number>([
  pdfjs.OPS.stroke,
  pdfjs.OPS.closeStroke,
  pdfjs.OPS.fill,
  pdfjs.OPS.eoFill,
  pdfjs.OPS.fillStroke,
  pdfjs.OPS.eoFillStroke,
  pdfjs.OPS.closeFillStroke,
  pdfjs.OPS.closeEOFillStroke,
]);
const PAINT_IMAGE = new Set<number>([
  pdfjs.OPS.paintImageXObject,
  pdfjs.OPS.paintInlineImageXObject,
  pdfjs.OPS.paintImageMaskXObject,
  pdfjs.OPS.paintSolidColorImageMask,
  pdfjs.OPS.paintImageXObjectRepeat,
  pdfjs.OPS.paintImageMaskXObjectRepeat,
  pdfjs.OPS.paintInlineImageXObjectGroup,
  pdfjs.OPS.paintImageMaskXObjectGroup,
]);

/**
 * Find figure areas on a page: clusters of drawn shapes and images, grown to
 * include the small text labels inside them. Text-heavy boxes (framed
 * paragraphs or code) and lone rules are not figures.
 */
export async function findFigureRegions(
  page: PdfjsPage,
  text: Array<{ bbox: BBox; fontSize: number; text: string }>,
): Promise<BBox[]> {
  const viewport = page.getViewport({ scale: 1 });
  const graphics = await collectGraphics(page, viewport.transform as unknown as Transform);
  const pageArea = viewport.width * viewport.height;

  const usable = graphics.filter((g) => {
    const area = width(g) * height(g);
    if (width(g) <= 0.5 && height(g) <= 0.5) return false;
    // Big painted paths are page backgrounds, panels or frames, not figure
    // content: they'd glue the whole page into one "figure". A figure is
    // defined by its smaller shapes. Large images (photos) still count.
    return g.image ? area < 0.9 * pageArea : area < 0.2 * pageArea;
  });

  const bodySize = mostCommonSize(text);
  const prose = proseText(text);
  const regions: BBox[] = [];
  for (const cluster of clusterBoxes(usable, 8)) {
    if (!looksLikeFigure(cluster)) continue;
    const drawing = cluster.map((g) => g as BBox).reduce(unionBBox);
    if (width(drawing) < 40 || height(drawing) < 30) continue;

    // The icon of a tip or warning box: decoration beside text, not a figure.
    if (width(drawing) < ICON_SIZE && height(drawing) < ICON_SIZE) {
      const beside = [...prose].filter(
        (t) =>
          center(t.bbox).y >= drawing.top &&
          center(t.bbox).y <= drawing.bottom &&
          t.bbox.left >= drawing.right &&
          t.bbox.left <= drawing.right + ICON_SIZE / 2,
      );
      if (beside.length >= 2) continue;
    }

    // Labels inside or just outside the drawing (axis titles, legends) belong
    // to it; captions ("Figure 1: …") and full lines of prose stay text.
    let region = drawing;
    for (const t of text) {
      if (CAPTION_START.test(t.text.trim())) continue;
      const inside = contains(expand(drawing, 2), center(t.bbox));
      const nearSmall =
        !prose.has(t) && intersects(t.bbox, expand(drawing, 14)) && t.fontSize < 0.95 * bodySize;
      if (inside || nearSmall) region = unionBBox(region, t.bbox);
    }
    // Some PDFs frame figure and caption together: cut the caption off.
    for (const t of text) {
      if (!CAPTION_START.test(t.text.trim()) || !contains(region, center(t.bbox))) continue;
      const mid = (region.top + region.bottom) / 2;
      if (center(t.bbox).y > mid)
        region = { ...region, bottom: Math.min(region.bottom, t.bbox.top - 2) };
      else region = { ...region, top: Math.max(region.top, t.bbox.bottom + 2) };
    }
    if (width(region) < 40 || height(region) < 30) continue;

    // A box drawn around a block of ordinary text (sidebar, framed code) is
    // still text: keep it readable and selectable.
    const inside = text.filter((t) => contains(region, center(t.bbox)));
    const proseLines = inside.filter(
      (t) => t.text.length >= PROSE_LENGTH && Math.abs(t.fontSize - bodySize) <= 0.1 * bodySize,
    );
    if (proseLines.length >= 6) continue;
    if (width(region) * height(region) > 0.85 * pageArea) continue;

    regions.push(expand(region, PAD));
  }
  return mergeOverlapping(regions);
}

/** Render each region of the page to PNG. */
export async function renderRegions(page: PdfjsPage, regions: BBox[]): Promise<PageFigure[]> {
  if (regions.length === 0) return [];
  const { createCanvas } = await import("@napi-rs/canvas");
  // One render per page: at a higher scale when any figure on it is small.
  const scale = regions.some((r) => width(r) < SMALL_FIGURE_WIDTH)
    ? SMALL_FIGURE_SCALE
    : RENDER_SCALE;
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // @napi-rs/canvas implements the canvas API pdf.js draws with.
  await page.render({ canvasContext: ctx, canvas, viewport } as unknown as Parameters<
    PdfjsPage["render"]
  >[0]).promise;

  const figures: PageFigure[] = [];
  for (const [index, region] of regions.entries()) {
    const x = Math.max(0, Math.floor(region.left * scale));
    const y = Math.max(0, Math.floor(region.top * scale));
    const w = Math.min(canvas.width - x, Math.ceil(width(region) * scale));
    const h = Math.min(canvas.height - y, Math.ceil(height(region) * scale));
    if (w <= 0 || h <= 0) continue;
    const crop = createCanvas(w, h);
    crop.getContext("2d").drawImage(canvas, x, y, w, h, 0, 0, w, h);
    const png = await crop.encode("png");
    figures.push({
      index,
      bbox: region,
      width: w,
      height: h,
      png: bytesToBase64(new Uint8Array(png)),
    });
  }
  return figures;
}

/** Page-space boxes (top-left origin) of every painted path and image. */
async function collectGraphics(page: PdfjsPage, viewportTransform: Transform): Promise<Graphic[]> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const out: Graphic[] = [];
  let ctm = IDENTITY;
  const stack: Transform[] = [];

  const push = (minX: number, minY: number, maxX: number, maxY: number, image: boolean) => {
    const m = multiplyTransforms(viewportTransform, ctm);
    const corners = [
      applyTransform(m, minX, minY),
      applyTransform(m, maxX, minY),
      applyTransform(m, maxX, maxY),
      applyTransform(m, minX, maxY),
    ];
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    out.push({
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
      image,
    });
  };

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]!;
    const args = argsArray[i] as unknown[] | null;
    switch (fn) {
      case pdfjs.OPS.save:
        stack.push(ctm);
        break;
      case pdfjs.OPS.restore:
        ctm = stack.pop() ?? IDENTITY;
        break;
      case pdfjs.OPS.transform:
        ctm = multiplyTransforms(ctm, args as unknown as Transform);
        break;
      case pdfjs.OPS.paintFormXObjectBegin: {
        stack.push(ctm);
        const matrix = args?.[0] as Transform | null | undefined;
        if (matrix) ctm = multiplyTransforms(ctm, matrix);
        break;
      }
      case pdfjs.OPS.paintFormXObjectEnd:
        ctm = stack.pop() ?? IDENTITY;
        break;
      case pdfjs.OPS.constructPath: {
        // pdf.js 5: [paintOp, [pathData], minMax]
        const paintOp = args?.[0] as number;
        const minMax = args?.[2] as ArrayLike<number> | null | undefined;
        if (PAINT_PATH.has(paintOp) && minMax && Number.isFinite(minMax[0])) {
          push(minMax[0]!, minMax[1]!, minMax[2]!, minMax[3]!, false);
        }
        break;
      }
      default:
        if (PAINT_IMAGE.has(fn)) push(0, 0, 1, 1, true);
    }
  }
  return out;
}

/** Group boxes whose `gap`-expanded bounds touch (union-find on overlaps). */
function clusterBoxes(boxes: Graphic[], gap: number): Graphic[][] {
  const parent = boxes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const sorted = boxes.map((b, i) => ({ b, i })).sort((a, z) => a.b.left - z.b.left);
  for (let s = 0; s < sorted.length; s++) {
    const a = sorted[s]!;
    for (let t = s + 1; t < sorted.length; t++) {
      const z = sorted[t]!;
      if (z.b.left > a.b.right + gap) break;
      if (intersects(expand(a.b, gap), z.b)) parent[find(a.i)] = find(z.i);
    }
  }
  const groups = new Map<number, Graphic[]>();
  boxes.forEach((b, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), b]);
  });
  return [...groups.values()];
}

/**
 * Enough drawing to be a picture: an image, several shapes, or a grid of
 * rules (a table). A single line or frame is decoration.
 */
function looksLikeFigure(cluster: Graphic[]): boolean {
  const thin = (g: Graphic) => Math.min(width(g), height(g)) < 1.5;
  if (cluster.some((g) => g.image && !thin(g) && width(g) * height(g) > 1600)) return true;
  const solid = cluster.filter((g) => !thin(g));
  if (solid.length >= 3) return true;
  const rules = cluster.filter(thin);
  const horizontal = rules.filter((g) => width(g) > height(g)).length;
  const vertical = rules.length - horizontal;
  return horizontal >= 3 && vertical >= 2;
}

function mergeOverlapping(regions: BBox[]): BBox[] {
  const result = [...regions];
  for (let merged = true; merged;) {
    merged = false;
    outer: for (let i = 0; i < result.length; i++) {
      for (let j = i + 1; j < result.length; j++) {
        if (intersects(result[i]!, result[j]!)) {
          result[i] = unionBBox(result[i]!, result[j]!);
          result.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return result.sort((a, b) => a.top - b.top || a.left - b.left);
}

type Text = { bbox: BBox; fontSize: number; text: string };

/** Text on lines long enough to be sentences (a line may be split into several runs). */
function proseText<T extends Text>(text: T[]): Set<T> {
  const sorted = text
    .filter((t) => t.text.trim())
    .sort((a, b) => a.bbox.bottom - b.bbox.bottom || a.bbox.left - b.bbox.left);
  const prose = new Set<T>();
  const used = new Set<T>();
  sorted.forEach((first, i) => {
    if (used.has(first)) return;
    const row = sorted
      .slice(i)
      .filter((t) => Math.abs(t.bbox.bottom - first.bbox.bottom) < 0.3 * first.fontSize)
      .sort((a, b) => a.bbox.left - b.bbox.left);
    let line: T[] = [];
    const flush = () => {
      if (line.reduce((n, t) => n + t.text.length, 0) >= PROSE_LENGTH)
        for (const t of line) prose.add(t);
      line = [];
    };
    for (const t of row) {
      used.add(t);
      const prev = line[line.length - 1];
      if (prev && t.bbox.left - prev.bbox.right > t.fontSize) flush();
      line.push(t);
    }
    flush();
  });
  return prose;
}

function mostCommonSize(text: Array<{ fontSize: number; text: string }>): number {
  const tally = new Map<number, number>();
  for (const t of text) {
    const s = Math.round(t.fontSize * 2) / 2;
    tally.set(s, (tally.get(s) ?? 0) + t.text.length);
  }
  let best = 10;
  let n = -1;
  for (const [s, c] of tally) if (c > n) [best, n] = [s, c];
  return best;
}

export function intersects(a: BBox, b: BBox): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

export function contains(box: BBox, p: { x: number; y: number }): boolean {
  return p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom;
}

export function center(b: BBox) {
  return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
}

function expand(b: BBox, d: number): BBox {
  return { left: b.left - d, top: b.top - d, right: b.right + d, bottom: b.bottom + d };
}

function width(b: BBox) {
  return b.right - b.left;
}

function height(b: BBox) {
  return b.bottom - b.top;
}
