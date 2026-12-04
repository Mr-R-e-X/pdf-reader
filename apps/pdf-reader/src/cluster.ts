import { bboxFromQuad, hullQuad, isHorizontal, normalizeAngle, unionBBox } from "./geometry.ts";
import type { Point, Quad, TextCell, TextRun } from "./types.ts";

function advanceOf(run: TextRun): number {
  const [ll, lr] = run.quad;
  return Math.hypot(lr.x - ll.x, lr.y - ll.y);
}

function wordGapThreshold(prev: TextRun, next: TextRun): number {
  const adv = Math.max(advanceOf(prev) / Math.max(prev.text.length, 1), 0.2 * prev.fontSize);
  const nextAdv = Math.max(advanceOf(next) / Math.max(next.text.length, 1), 0.2 * next.fontSize);
  const neighbor = Math.min(adv, nextAdv);
  return Math.min(Math.max(0.35 * neighbor, 0.2 * prev.fontSize), 1.0 * prev.fontSize);
}

function writingAxisGap(prev: TextRun, next: TextRun): number {
  if (isHorizontal(prev.angleDeg)) {
    if (prev.direction === "rtl") {
      return prev.bbox.left - next.bbox.right;
    }
    return next.bbox.left - prev.bbox.right;
  }
  return next.bbox.top - prev.bbox.bottom;
}

function baselineDelta(prev: TextRun, next: TextRun): number {
  if (isHorizontal(prev.angleDeg)) {
    return Math.abs(next.baseline.y - prev.baseline.y);
  }
  return Math.abs(next.baseline.x - prev.baseline.x);
}

function isWideWhitespace(run: TextRun): boolean {
  if (!/^\s+$/.test(run.text)) return false;
  return advanceOf(run) > 1.5 * Math.max(run.fontSize, 1);
}

function sameLine(prev: TextRun, next: TextRun): boolean {
  if (prev.hasEol) return false;
  // pdf.js often emits a single space whose advance spans a column gutter.
  // Treat that as a hard line break (column split → new line).
  if (isWideWhitespace(prev) || isWideWhitespace(next)) return false;

  const angleDiff = Math.abs(normalizeAngle(prev.angleDeg) - normalizeAngle(next.angleDeg));
  if (angleDiff > 15 && angleDiff < 165) return false;

  const fontRef = Math.max(prev.fontSize, next.fontSize, 1);
  if (baselineDelta(prev, next) > Math.max(2, 0.5 * fontRef)) return false;

  const gap = writingAxisGap(prev, next);
  if (gap > 1.5 * fontRef) return false;

  return true;
}

function styleFrom(run: TextRun) {
  return {
    fontName: run.fontName,
    fontSize: run.fontSize,
    weight: run.weight,
    italic: run.italic,
    styleKnown: run.styleKnown,
  };
}

function cellFromRuns(runs: TextRun[], text: string, approximate = false): TextCell {
  const first = runs[0]!;
  const quad = hullQuad(runs.map((r) => r.quad));
  const bbox = runs.map((r) => r.bbox).reduce((a, b) => unionBBox(a, b));
  return {
    text,
    bbox,
    quad,
    baseline: { ...first.baseline },
    ...styleFrom(first),
    approximate: approximate || undefined,
  };
}

/** Approximate per-token quads by dividing a run's advance evenly across non-space chars. */
function sliceRunTokens(run: TextRun): TextCell[] {
  const tokens: { text: string; startChar: number; endChar: number }[] = [];
  let nonSpace = 0;
  let i = 0;
  while (i < run.text.length) {
    while (i < run.text.length && /\s/.test(run.text[i]!)) i++;
    if (i >= run.text.length) break;
    const start = i;
    const startChar = nonSpace;
    while (i < run.text.length && !/\s/.test(run.text[i]!)) {
      nonSpace++;
      i++;
    }
    tokens.push({
      text: run.text.slice(start, i),
      startChar,
      endChar: nonSpace,
    });
  }

  if (tokens.length === 0) return [];
  if (tokens.length === 1 && !/\s/.test(run.text)) {
    return [cellFromRuns([run], run.text)];
  }

  const totalAdvance = advanceOf(run);
  const unit = totalAdvance / Math.max(nonSpace, 1);
  const [ll, , , ul] = run.quad;
  const xDir: Point = {
    x: (run.quad[1].x - ll.x) / Math.max(totalAdvance, 1e-6),
    y: (run.quad[1].y - ll.y) / Math.max(totalAdvance, 1e-6),
  };
  const yUp: Point = {
    x: ul.x - ll.x,
    y: ul.y - ll.y,
  };

  return tokens.map((token) => {
    const t0 = token.startChar * unit;
    const t1 = token.endChar * unit;
    const sliceQuad: Quad = [
      { x: ll.x + xDir.x * t0, y: ll.y + xDir.y * t0 },
      { x: ll.x + xDir.x * t1, y: ll.y + xDir.y * t1 },
      { x: ll.x + xDir.x * t1 + yUp.x, y: ll.y + xDir.y * t1 + yUp.y },
      { x: ll.x + xDir.x * t0 + yUp.x, y: ll.y + xDir.y * t0 + yUp.y },
    ];
    return {
      text: token.text,
      bbox: bboxFromQuad(sliceQuad),
      quad: sliceQuad,
      baseline: {
        x: run.baseline.x + xDir.x * t0,
        y: run.baseline.y + xDir.y * t0,
      },
      ...styleFrom(run),
      approximate: true as const,
    };
  });
}

function sortRunsForClustering(runs: TextRun[]): TextRun[] {
  return [...runs].sort((a, b) => {
    const aH = isHorizontal(a.angleDeg);
    const bH = isHorizontal(b.angleDeg);
    if (aH && bH) {
      const dy = a.baseline.y - b.baseline.y;
      if (Math.abs(dy) > 1) return dy;
      return a.baseline.x - b.baseline.x;
    }
    if (!aH && !bH) {
      const dx = a.baseline.x - b.baseline.x;
      if (Math.abs(dx) > 1) return dx;
      return a.baseline.y - b.baseline.y;
    }
    return aH ? -1 : 1;
  });
}

/**
 * Cluster runs into words.
 *
 * 1. Split each run on Unicode whitespace into tokens.
 * 2. Between adjacent same-line tokens from different runs, a gap above
 *    `0.35 * neighboring advance` starts a new word; a smaller gap
 *    concatenates with no added space (kerning split of one word).
 */
export function clusterWords(runs: TextRun[]): TextCell[] {
  if (runs.length === 0) return [];

  const ordered = sortRunsForClustering(runs);

  // Flatten to token pieces, remembering the source run for gap checks.
  type Piece = {
    cell: TextCell;
    source: TextRun;
    /** True if this token was preceded by whitespace inside its run. */
    afterSpace: boolean;
  };

  const pieces: Piece[] = [];
  let forceBreak = false;
  for (const run of ordered) {
    if (isWideWhitespace(run)) {
      forceBreak = true;
      continue;
    }
    const tokens = sliceRunTokens(run);
    let cursor = 0;
    for (let t = 0; t < tokens.length; t++) {
      const cell = tokens[t]!;
      const idx = run.text.indexOf(cell.text, cursor);
      const afterSpace = forceBreak || t > 0 || (idx > 0 && /\s/.test(run.text[idx - 1]!));
      forceBreak = false;
      cursor = idx + cell.text.length;
      pieces.push({ cell, source: run, afterSpace });
    }
  }

  if (pieces.length === 0) return [];

  const words: TextCell[] = [];
  let group: Piece[] = [pieces[0]!];

  const flush = () => {
    if (group.length === 0) return;
    if (group.length === 1) {
      words.push(group[0]!.cell);
    } else {
      // Concatenate without spaces — these were kerning splits.
      const text = group.map((p) => p.cell.text).join("");
      const fakeRuns = group.map((p) => ({
        ...p.source,
        text: p.cell.text,
        quad: p.cell.quad,
        bbox: p.cell.bbox,
        baseline: p.cell.baseline,
      }));
      words.push(
        cellFromRuns(
          fakeRuns,
          text,
          group.some((p) => p.cell.approximate),
        ),
      );
    }
    group = [];
  };

  for (let i = 1; i < pieces.length; i++) {
    const prev = group[group.length - 1]!;
    const next = pieces[i]!;

    if (next.afterSpace || !sameLine(prev.source, next.source)) {
      flush();
      group = [next];
      continue;
    }

    const gap = writingAxisGap(
      { ...prev.source, bbox: prev.cell.bbox, quad: prev.cell.quad },
      { ...next.source, bbox: next.cell.bbox, quad: next.cell.quad },
    );
    const threshold = wordGapThreshold(prev.source, next.source);
    if (gap > threshold) {
      flush();
      group = [next];
    } else {
      group.push(next);
    }
  }
  flush();
  return words;
}

/**
 * Cluster runs into lines using baseline proximity and writing-axis gap.
 * Words within a line are joined with a single ASCII space when the gap
 * exceeds the word threshold; otherwise concatenated (kerning).
 */
export function clusterLines(runs: TextRun[]): TextCell[] {
  if (runs.length === 0) return [];

  const ordered = sortRunsForClustering(runs);
  const lines: TextCell[] = [];
  let group: TextRun[] = [];

  const flush = () => {
    if (group.length === 0) return;
    lines.push(cellFromRuns(group, joinRunText(group)));
    group = [];
  };

  for (const run of ordered) {
    // Drop column-gutter spaces; they only exist to separate lines.
    if (isWideWhitespace(run)) {
      flush();
      continue;
    }
    if (group.length === 0) {
      group.push(run);
      continue;
    }
    const prev = group[group.length - 1]!;
    if (sameLine(prev, run)) {
      group.push(run);
    } else {
      flush();
      group.push(run);
    }
  }
  flush();
  return lines;
}

/**
 * Join runs that sit on one line (in writing order) into text: a space where
 * the gap exceeds the word threshold, nothing where it's a kerning split.
 */
export function joinRunText(runs: TextRun[]): string {
  if (runs.length === 0) return "";
  let text = runs[0]!.text;
  for (let i = 1; i < runs.length; i++) {
    const prev = runs[i - 1]!;
    const next = runs[i]!;
    if (gapIsWordBreak(prev, next) || /\s$/.test(prev.text) || /^\s/.test(next.text)) {
      text = `${text.replace(/\s+$/, "")} ${next.text.replace(/^\s+/, "")}`;
    } else {
      text += next.text;
    }
  }
  return text.replace(/\s+/g, " ").trim();
}

/** True when the gap between two same-line runs separates words. */
export function gapIsWordBreak(prev: TextRun, next: TextRun): boolean {
  return writingAxisGap(prev, next) > wordGapThreshold(prev, next);
}

/** Exported for unit tests. */
export const _test = {
  sameLine,
  wordGapThreshold,
  writingAxisGap,
  sortRunsForClustering,
};
