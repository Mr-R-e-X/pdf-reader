import { gapIsWordBreak } from "./cluster.ts";
import { isHorizontal, unionBBox } from "./geometry.ts";
import type {
  BBox,
  PageBlock,
  PageFigure,
  ReadingBlock,
  TextCell,
  TextMark,
  TextRun,
} from "./types.ts";

/** Top/bottom share of the page treated as header/footer margin. */
const MARGIN_ZONE = 0.08;
const BULLET =
  /^\s*(?:[•●○◦▪▫■□‣⁃∙·\-–—*]|\(?(?:\d{1,3}|[a-zA-Z]|[ivxlcdm]{1,6})[.)]|\[\d{1,4}\])\s+/;
const SENTENCE_END = /[.!?:;"”’)\]]$/;
const CAPTION = /^(?:figure|fig\.|table|listing|chart|exhibit)\s*[\dIVX]+[a-z]?\s*[.:—–-]/i;
const MONO_FONT =
  /courier|mono|consol|menlo|cmtt|typewriter|inconsolata|lucida ?console|andale|source ?code|fira ?code|jetbrains|letter ?gothic/i;
const MATH_ITALIC_FONT = /cmmi|math.*italic|italic.*math/i;

/**
 * Turn one parsed page into reading-ordered blocks (paragraphs, heading
 * candidates, list items, code listings, figures). Handles multi-column
 * layouts by finding column gutters and reading each column top to bottom.
 * Text inside `figures` is dropped: it's part of the figure's image.
 */
export function layoutPage(
  page: { width: number; height: number; runs: TextRun[]; lines: TextCell[] },
  figures: Array<Pick<PageFigure, "index" | "bbox">> = [],
): PageBlock[] {
  const textRuns = page.runs.filter((r) => r.text.trim() !== "");
  const horizontal = textRuns.filter((r) => isHorizontal(r.angleDeg));
  // Pages of mostly rotated/vertical text: fall back to the line clustering.
  if (horizontal.length < textRuns.length / 2) {
    return blocksFromFlows([page.lines.map(lineFromCell)], page);
  }

  const inFigure = (r: TextRun) =>
    figures.some(({ bbox }) => {
      const x = (r.bbox.left + r.bbox.right) / 2;
      const y = (r.bbox.top + r.bbox.bottom) / 2;
      return x >= bbox.left && x <= bbox.right && y >= bbox.top && y <= bbox.bottom;
    });
  const fragments = rowsToFragments(groupRows(horizontal.filter((r) => !inFigure(r))));
  const columns = findColumns(fragments, page.width);
  const bodySize = dominantStyle(fragments).fontSize || 10;
  const figureFragments = figures.map((f) => figureFragment(f.index, f.bbox, bodySize));
  const flows = orderIntoFlows([...fragments, ...figureFragments], columns);
  return blocksFromFlows(flows, page);
}

/**
 * Join per-page blocks into the document's reading blocks: drop running
 * headers/footers and page numbers, detect headings and captions, and merge
 * paragraphs that continue across columns or pages.
 */
export function assembleBlocks(
  pages: Array<{
    pageNumber: number;
    blocks: PageBlock[];
    figures?: Array<Pick<PageFigure, "index" | "width" | "height">>;
  }>,
): ReadingBlock[] {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const repeated = repeatedMarginTexts(ordered);
  const figureSize = new Map<string, Pick<PageFigure, "index" | "width" | "height">>(
    ordered.flatMap((p) =>
      (p.figures ?? []).map((f) => [`${p.pageNumber}:${f.index}`, f] as const),
    ),
  );
  const withoutMargins = ordered.flatMap(({ pageNumber, blocks }) =>
    blocks.filter((b) => !isMarginNoise(b, repeated)).map((b) => ({ ...b, pageNumber })),
  );

  const bodySize = bodyFontSize(withoutMargins.filter((b) => b.kind === "text"));
  // Chart ticks and figure numbers: short, no letters, smaller than body text.
  const kept = withoutMargins.filter(
    (b) =>
      b.kind !== "text" ||
      !(b.text.length < 16 && !/\p{L}/u.test(b.text) && b.fontSize < 0.95 * bodySize),
  );
  const headingLevel = headingLevels(kept, bodySize);

  const result: ReadingBlock[] = [];
  let prev: { block: ReadingBlock; fontSize: number } | null = null;
  for (const b of kept) {
    if (b.kind === "figure") {
      const size = figureSize.get(`${b.pageNumber}:${b.figureIndex}`);
      if (!size) continue;
      const block: ReadingBlock = {
        seq: result.length,
        kind: "figure",
        text: "",
        figure: { page: b.pageNumber, index: size.index, width: size.width, height: size.height },
        pageStart: b.pageNumber,
        pageEnd: b.pageNumber,
      };
      result.push(block);
      prev = { block, fontSize: b.fontSize };
      continue;
    }

    const level = b.kind === "text" ? headingLevel(b) : null;
    const kind: ReadingBlock["kind"] =
      b.kind === "code"
        ? "code"
        : level !== null
          ? "heading"
          : CAPTION.test(b.text)
            ? "caption"
            : b.listItem
              ? "list-item"
              : "paragraph";

    // A code listing cut by a column or page break continues in the next block.
    if (prev && kind === "code" && prev.block.kind === "code") {
      prev.block.text = `${prev.block.text}\n${b.text}`;
      prev.block.pageEnd = b.pageNumber;
      continue;
    }

    if (
      prev &&
      kind === "paragraph" &&
      prev.block.kind === "paragraph" &&
      continuesParagraph(prev.block.text, b.text) &&
      Math.abs(prev.fontSize - b.fontSize) <= 0.12 * Math.max(prev.fontSize, b.fontSize)
    ) {
      const merged = joinMarkedText(
        { text: prev.block.text, marks: prev.block.marks ?? [] },
        { text: b.text, marks: b.marks },
      );
      prev.block.text = merged.text;
      prev.block.marks = merged.marks;
      prev.block.pageEnd = b.pageNumber;
      continue;
    }

    // Headings are styled as a whole; their inline marks would only repeat it.
    const marks = kind === "heading" || kind === "code" ? [] : b.marks;
    const block: ReadingBlock = {
      seq: result.length,
      kind,
      ...(level !== null ? { level } : {}),
      text: b.text,
      ...(marks.length > 0 ? { marks } : {}),
      pageStart: b.pageNumber,
      pageEnd: b.pageNumber,
    };
    result.push(block);
    prev = { block, fontSize: b.fontSize };
  }
  return result;
}

// ---------------------------------------------------------------------------
// Styled text pieces: text is built from pieces so bold/italic/code ranges
// survive line joining, whitespace collapsing and de-hyphenation.

type Style = { bold: boolean; italic: boolean; mono: boolean };
type Piece = Style & { text: string };

const PLAIN: Style = { bold: false, italic: false, mono: false };

function styleOfRun(run: TextRun): Style {
  return {
    bold: run.weight >= 600,
    italic: run.italic || MATH_ITALIC_FONT.test(run.fontName),
    mono: MONO_FONT.test(run.fontName),
  };
}

/** Style shared by two pieces (for the space between them). */
function commonStyle(a: Style, b: Style): Style {
  return { bold: a.bold && b.bold, italic: a.italic && b.italic, mono: a.mono && b.mono };
}

/** Pieces for runs on one line, with spaces where the gaps separate words. */
function piecesFromRuns(runs: TextRun[]): Piece[] {
  const pieces: Piece[] = [];
  runs.forEach((run, i) => {
    const style = styleOfRun(run);
    const prev = runs[i - 1];
    if (prev && gapIsWordBreak(prev, run)) {
      pieces.push({ text: " ", ...commonStyle(styleOfRun(prev), style) });
    }
    pieces.push({ text: run.text, ...style });
  });
  return pieces;
}

/** Collapse runs of whitespace to one space and trim the ends. */
function collapseWhitespace(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  let pendingSpace: Piece | null = null;
  let started = false;
  for (const piece of pieces) {
    let text = "";
    for (const ch of piece.text) {
      if (/\s/.test(ch)) {
        if (started && !pendingSpace && text === "") pendingSpace = { ...piece, text: " " };
        else if (started && !pendingSpace) {
          out.push({ ...piece, text });
          text = "";
          pendingSpace = { ...piece, text: " " };
        }
      } else {
        if (pendingSpace) {
          out.push(pendingSpace);
          pendingSpace = null;
        }
        text += ch;
        started = true;
      }
    }
    if (text) out.push({ ...piece, text });
  }
  return mergeSameStyle(out);
}

/** Trim only the ends (code keeps its inner spacing). */
function trimEnds(pieces: Piece[]): Piece[] {
  const out = pieces.map((p) => ({ ...p }));
  while (out.length && !out[0]!.text.trimStart()) out.shift();
  while (out.length && !out[out.length - 1]!.text.trimEnd()) out.pop();
  if (out.length) {
    out[0]!.text = out[0]!.text.trimStart();
    out[out.length - 1]!.text = out[out.length - 1]!.text.trimEnd();
  }
  return out;
}

function mergeSameStyle(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last && last.bold === p.bold && last.italic === p.italic && last.mono === p.mono) {
      last.text += p.text;
    } else out.push({ ...p });
  }
  return out;
}

function piecesText(pieces: Piece[]): string {
  return pieces.map((p) => p.text).join("");
}

/** Join two lines of a paragraph, removing end-of-line hyphenation. */
function joinPieces(a: Piece[], b: Piece[]): Piece[] {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const last = a[a.length - 1]!;
  const first = b[0]!;
  const left = piecesText(a);
  const right = piecesText(b);
  if (/­$/.test(left) || (/[\p{L}]-$/u.test(left) && /^\p{Ll}/u.test(right))) {
    const trimmed = [...a.slice(0, -1), { ...last, text: last.text.slice(0, -1) }];
    return mergeSameStyle([...trimmed, ...b]);
  }
  return mergeSameStyle([...a, { text: " ", ...commonStyle(last, first) }, ...b]);
}

/** Text plus bold/italic/code ranges from styled pieces. */
function toMarkedText(pieces: Piece[]): { text: string; marks: TextMark[] } {
  let text = "";
  const marks: TextMark[] = [];
  const open: Partial<Record<TextMark["style"], TextMark>> = {};
  for (const p of pieces) {
    const from = text.length;
    text += p.text;
    const flags: Array<[TextMark["style"], boolean]> = [
      ["bold", p.bold],
      ["italic", p.italic],
      ["code", p.mono],
    ];
    for (const [style, on] of flags) {
      const current = open[style];
      if (on && current && current.to === from) current.to = text.length;
      else if (on) {
        const mark = { from, to: text.length, style };
        marks.push(mark);
        open[style] = mark;
      }
    }
  }
  // Marks shouldn't start or end on a space.
  return {
    text,
    marks: marks
      .map((m) => {
        let { from, to } = m;
        while (from < to && /\s/.test(text[from]!)) from++;
        while (to > from && /\s/.test(text[to - 1]!)) to--;
        return { ...m, from, to };
      })
      .filter((m) => m.to > m.from)
      .sort((x, y) => x.from - y.from || x.to - y.to),
  };
}

/** Join two marked paragraphs (continuation across a column/page break). */
function joinMarkedText(
  a: { text: string; marks: TextMark[] },
  b: { text: string; marks: TextMark[] },
): { text: string; marks: TextMark[] } {
  const left = a.text.replace(/\s+$/, "");
  const right = b.text.replace(/^\s+/, "");
  const dehyphen = /­$/.test(left) || (/[\p{L}]-$/u.test(left) && /^\p{Ll}/u.test(right));
  const head = dehyphen ? left.slice(0, -1) : left;
  const offset = dehyphen ? head.length : head.length + 1;
  const marks = [
    ...a.marks.map((m) => ({ ...m, to: Math.min(m.to, head.length) })).filter((m) => m.to > m.from),
    ...b.marks.map((m) => ({ ...m, from: m.from + offset, to: m.to + offset })),
  ];
  return { text: dehyphen ? head + right : `${head} ${right}`, marks };
}

// ---------------------------------------------------------------------------
// Rows and fragments

type StyleStats = {
  fontSize: number;
  weight: number;
  italic: boolean;
  /** Share of characters set in bold / monospace. */
  boldShare: number;
  monoShare: number;
};

type Fragment = StyleStats & {
  pieces: Piece[];
  bbox: BBox;
  baseline: number;
  /** Average monospace character width (for code indentation). */
  charWidth: number;
  /** Set for the stand-in fragment of a figure. */
  figure?: number;
};

/** Group runs whose baselines line up into rows, each sorted left to right. */
function groupRows(runs: TextRun[]): TextRun[][] {
  const sorted = [...runs].sort((a, b) => a.baseline.y - b.baseline.y || a.bbox.left - b.bbox.left);
  const rows: TextRun[][] = [];
  let row: TextRun[] = [];
  let rowBaseline = 0;
  for (const run of sorted) {
    const tol = 0.4 * Math.max(run.fontSize, 1);
    if (row.length > 0 && Math.abs(run.baseline.y - rowBaseline) <= tol) {
      row.push(run);
    } else {
      if (row.length > 0) rows.push(row);
      row = [run];
      rowBaseline = run.baseline.y;
    }
  }
  if (row.length > 0) rows.push(row);
  return rows.map((r) => r.sort((a, b) => a.bbox.left - b.bbox.left));
}

/** Split each row where a horizontal gap is wide enough to be a gutter or tab. */
function rowsToFragments(rows: TextRun[][]): Fragment[] {
  const fragments: Fragment[] = [];
  for (const row of rows) {
    let current: TextRun[] = [];
    for (const run of row) {
      const prev = current[current.length - 1];
      if (prev) {
        const gap = run.bbox.left - prev.bbox.right;
        const font = Math.max(prev.fontSize, run.fontSize, 1);
        // Monospace text may use wide runs of spaces for alignment.
        const limit = styleOfRun(prev).mono && styleOfRun(run).mono ? 3 * font : 0.9 * font;
        if (gap > limit || gap < -0.5 * font) {
          fragments.push(makeFragment(current));
          current = [];
        }
      }
      current.push(run);
    }
    if (current.length > 0) fragments.push(makeFragment(current));
  }
  return fragments;
}

function makeFragment(runs: TextRun[]): Fragment {
  const mono = runs.filter((r) => styleOfRun(r).mono && r.text.trim());
  const monoChars = mono.reduce((n, r) => n + r.text.length, 0);
  const monoWidth = mono.reduce((w, r) => w + (r.bbox.right - r.bbox.left), 0);
  return {
    pieces: piecesFromRuns(runs),
    bbox: runs.map((r) => r.bbox).reduce(unionBBox),
    baseline: median(runs.map((r) => r.baseline.y)),
    charWidth: monoChars > 0 ? monoWidth / monoChars : 0.6 * runs[0]!.fontSize,
    ...dominantStyle(
      runs.map((r) => ({
        text: r.text,
        fontSize: r.fontSize,
        weight: r.weight,
        italic: r.italic,
        monoShare: styleOfRun(r).mono ? 1 : 0,
      })),
    ),
  };
}

function figureFragment(index: number, bbox: BBox, fontSize: number): Fragment {
  return {
    pieces: [],
    bbox,
    baseline: bbox.bottom,
    charWidth: 0,
    fontSize,
    weight: 400,
    italic: false,
    boldShare: 0,
    monoShare: 0,
    figure: index,
  };
}

/**
 * Font size/weight/italic covering the most characters, plus the shares of
 * characters that are bold and monospace (a bold run-in lead shouldn't make a
 * whole line "bold").
 */
function dominantStyle(
  items: Array<{
    text?: string;
    pieces?: Piece[];
    fontSize: number;
    weight: number;
    italic: boolean;
    boldShare?: number;
    monoShare?: number;
  }>,
): StyleStats {
  const tally = new Map<string, { n: number; fontSize: number; weight: number; italic: boolean }>();
  let chars = 0;
  let boldChars = 0;
  let monoChars = 0;
  for (const it of items) {
    const n = (it.text ?? (it.pieces ? piecesText(it.pieces) : "")).trim().length;
    const key = `${Math.round(it.fontSize * 2) / 2}|${it.weight >= 600}|${it.italic}`;
    const entry = tally.get(key) ?? {
      n: 0,
      fontSize: it.fontSize,
      weight: it.weight,
      italic: it.italic,
    };
    entry.n += n;
    tally.set(key, entry);
    chars += n;
    boldChars += n * (it.boldShare ?? (it.weight >= 600 ? 1 : 0));
    monoChars += n * (it.monoShare ?? 0);
  }
  let best = { n: -1, fontSize: 0, weight: 400, italic: false };
  for (const entry of tally.values()) if (entry.n > best.n) best = entry;
  const boldShare = chars > 0 ? boldChars / chars : 0;
  return {
    fontSize: best.fontSize,
    weight: boldShare >= 0.8 ? Math.max(best.weight, 700) : Math.min(best.weight, 400),
    italic: best.italic,
    boldShare,
    monoShare: chars > 0 ? monoChars / chars : 0,
  };
}

// ---------------------------------------------------------------------------
// Columns

type Column = { left: number; right: number };

/**
 * Find column gutters: vertical strips that narrow fragments (column-width
 * text) never cross, with substantial text on both sides. Full-width lines
 * (titles, abstracts) are ignored here so they can't hide a gutter.
 */
function findColumns(fragments: Fragment[], pageWidth: number): Column[] {
  const bodySize = dominantStyle(fragments).fontSize;
  const narrow = (f: Fragment) =>
    f.bbox.right - f.bbox.left < 0.6 * pageWidth && piecesText(f.pieces).length >= 10;
  // First only main-size text, so centered titles/author lines in other sizes
  // can't hide a gutter. If that finds none, use every non-tiny size: a column
  // may hold references in one size beside a code listing in another.
  const strict = fragments.filter(
    (f) => narrow(f) && Math.abs(f.fontSize - bodySize) <= 0.08 * bodySize,
  );
  const loose = fragments.filter((f) => narrow(f) && f.fontSize >= 0.7 * bodySize);
  const fromStrict = gutterColumns(strict, pageWidth);
  const fromLoose = gutterColumns(loose, pageWidth);
  // Same gutters found both ways: the gap left by *all* text is the truer
  // middle (main-size text alone may stop short of the gutter on one side).
  if (fromStrict && fromLoose && sameGutters(fromStrict, fromLoose)) return fromLoose;
  return fromStrict ?? fromLoose ?? [WHOLE_PAGE];
}

function sameGutters(a: Column[], b: Column[]): boolean {
  return a.length === b.length && a.every((c, i) => i === 0 || Math.abs(c.left - b[i]!.left) < 25);
}

const WHOLE_PAGE: Column = { left: -Infinity, right: Infinity };

/** Columns split at gutters that `narrow` fragments leave open, or null. */
function gutterColumns(narrow: Fragment[], pageWidth: number): Column[] | null {
  if (narrow.length < 8) return null;

  const width = Math.ceil(pageWidth) + 1;
  const coverage = new Array<number>(width).fill(0);
  for (const f of narrow) {
    const from = Math.max(0, Math.floor(f.bbox.left));
    const to = Math.min(width - 1, Math.ceil(f.bbox.right));
    for (let x = from; x <= to; x++) coverage[x]!++;
  }

  const left = Math.min(...narrow.map((f) => f.bbox.left));
  const right = Math.max(...narrow.map((f) => f.bbox.right));
  const allowed = Math.max(1, Math.floor(0.05 * narrow.length));
  const minGap = 6;
  const minSide = Math.max(3, 0.15 * narrow.length);

  const gutters: number[] = [];
  let start = -1;
  for (let x = Math.max(0, Math.ceil(left)); x <= Math.min(width - 1, Math.floor(right)); x++) {
    const open = coverage[x]! <= allowed;
    if (open && start < 0) start = x;
    if ((!open || x === Math.floor(right)) && start >= 0) {
      const end = open ? x : x - 1;
      if (end - start + 1 >= minGap) {
        const leftSide = narrow.filter((f) => f.bbox.right <= start + 2).length;
        const rightSide = narrow.filter((f) => f.bbox.left >= end - 2).length;
        if (leftSide >= minSide && rightSide >= minSide) gutters.push((start + end) / 2);
      }
      start = -1;
    }
  }
  // A real column is wide; a "gutter" a few points inside a column (indented
  // code lines) would create a sliver column and scramble the reading order.
  const minColumn = 0.15 * pageWidth;
  const kept: number[] = [];
  for (const g of gutters) {
    const prevEdge = kept[kept.length - 1] ?? left;
    if (g - prevEdge >= minColumn && right - g >= minColumn) kept.push(g);
  }
  if (kept.length === 0 || kept.length > 2) return null;

  const edges = [-Infinity, ...kept, Infinity];
  return edges.slice(0, -1).map((l, i) => ({ left: l, right: edges[i + 1]! }));
}

/**
 * Index of the column holding (almost all of) a fragment, or -1 if it really
 * spans a gutter. Lines that poke a few points past the gutter line still
 * belong to their column.
 */
function columnOf(f: Fragment, columns: Column[]): number {
  const width = Math.max(f.bbox.right - f.bbox.left, 1);
  // A short word ("page." at the end of a justified line) goes by its center.
  if (width < 40) {
    const x = (f.bbox.left + f.bbox.right) / 2;
    return columns.findIndex((c) => x >= c.left && x < c.right);
  }
  return columns.findIndex((c) => {
    const inside = Math.min(f.bbox.right, c.right) - Math.max(f.bbox.left, c.left);
    return inside >= 0.85 * width;
  });
}

/**
 * Reading order: walk the page top to bottom; spanning fragments (titles,
 * full-width text and figures) split the page into bands, and inside a band
 * each column is read in full before the next.
 */
function orderIntoFlows(fragments: Fragment[], columns: Column[]): Line[][] {
  const flows: Line[][] = [];
  const sorted = [...fragments].sort(
    (a, b) => a.bbox.top - b.bbox.top || a.bbox.left - b.bbox.left,
  );

  let band: Fragment[][] = columns.map(() => []);
  let spanning: Fragment[] = [];
  const flushBand = () => {
    for (const col of band) if (col.length > 0) flows.push(fragmentsToLines(col));
    band = columns.map(() => []);
  };
  const flushSpanning = () => {
    if (spanning.length > 0) flows.push(fragmentsToLines(spanning));
    spanning = [];
  };

  for (const f of sorted) {
    const col = columns.length > 1 ? columnOf(f, columns) : 0;
    if (col < 0) {
      flushBand();
      spanning.push(f);
    } else {
      flushSpanning();
      band[col]!.push(f);
    }
  }
  flushBand();
  flushSpanning();
  return flows;
}

// ---------------------------------------------------------------------------
// Lines and blocks

type Line = StyleStats & {
  pieces: Piece[];
  bbox: BBox;
  baseline: number;
  charWidth: number;
  figure?: number;
};

/** Merge fragments of one flow that share a baseline into lines. */
function fragmentsToLines(fragments: Fragment[]): Line[] {
  const sorted = [...fragments].sort(
    (a, b) => a.baseline - b.baseline || a.bbox.left - b.bbox.left,
  );
  const lines: Line[] = [];
  let group: Fragment[] = [];
  const flush = () => {
    if (group.length === 0) return;
    group.sort((a, b) => a.bbox.left - b.bbox.left);
    const pieces: Piece[] = [];
    group.forEach((g, i) => {
      if (i > 0) pieces.push({ text: " ", ...PLAIN });
      pieces.push(...g.pieces);
    });
    lines.push({
      pieces,
      bbox: group.map((g) => g.bbox).reduce(unionBBox),
      baseline: group[0]!.baseline,
      charWidth: median(group.map((g) => g.charWidth)),
      ...dominantStyle(group),
    });
    group = [];
  };
  for (const f of sorted) {
    if (f.figure !== undefined) {
      flush();
      lines.push({ ...f });
      continue;
    }
    const first = group[0];
    if (first && Math.abs(f.baseline - first.baseline) > 0.4 * Math.max(f.fontSize, 1)) flush();
    group.push(f);
  }
  flush();
  return lines;
}

function lineFromCell(cell: TextCell): Line {
  const mono = MONO_FONT.test(cell.fontName);
  return {
    pieces: [{ text: cell.text, bold: cell.weight >= 600, italic: cell.italic, mono }],
    bbox: cell.bbox,
    baseline: cell.baseline.y,
    charWidth: 0.6 * cell.fontSize,
    fontSize: cell.fontSize,
    weight: cell.weight,
    italic: cell.italic,
    boldShare: cell.weight >= 600 ? 1 : 0,
    monoShare: mono ? 1 : 0,
  };
}

const isCode = (line: Line) => line.figure === undefined && line.monoShare >= 0.8;

function blocksFromFlows(flows: Line[][], page: { width: number; height: number }): PageBlock[] {
  const blocks: PageBlock[] = [];
  for (const flow of flows) {
    if (flow.length === 0) continue;
    const textLines = flow.filter((l) => l.figure === undefined);
    const flowLeft = Math.min(...textLines.map((l) => l.bbox.left));
    const flowRight = Math.max(...textLines.map((l) => l.bbox.right));
    const pitch = typicalPitch(textLines);

    let current: Line[] = [];
    const flush = () => {
      if (current.length > 0) blocks.push(makeBlock(current, page, pitch));
      current = [];
    };
    for (const line of flow) {
      const prev = current[current.length - 1];
      if (prev && startsNewBlock(prev, line, current, { flowLeft, flowRight, pitch })) flush();
      current.push(line);
    }
    flush();
  }
  return blocks;
}

/** Median baseline-to-baseline distance between consecutive same-size lines. */
function typicalPitch(flow: Line[]): number {
  const deltas: number[] = [];
  for (let i = 1; i < flow.length; i++) {
    const a = flow[i - 1]!;
    const b = flow[i]!;
    const d = b.baseline - a.baseline;
    if (Math.abs(a.fontSize - b.fontSize) < 0.5 && d > 0.8 * a.fontSize && d < 2.5 * a.fontSize) {
      deltas.push(d);
    }
  }
  const fallback = 1.2 * (median(flow.map((l) => l.fontSize)) || 10);
  return deltas.length > 0 ? median(deltas) : fallback;
}

function startsNewBlock(
  prev: Line,
  line: Line,
  block: Line[],
  flow: { flowLeft: number; flowRight: number; pitch: number },
): boolean {
  if (prev.figure !== undefined || line.figure !== undefined) return true;
  if (isCode(prev) !== isCode(line)) return true;

  const delta = line.baseline - prev.baseline;
  // A code listing stays one block across its blank lines.
  if (isCode(prev) && isCode(line))
    return delta <= 0 || delta > 4 * Math.max(flow.pitch, prev.fontSize);

  const font = Math.max(prev.fontSize, line.fontSize, 1);
  if (Math.abs(prev.fontSize - line.fontSize) > 0.12 * font) return true;
  // Switching between all-bold and plain lines (a mixed line is neither).
  if (
    (prev.boldShare >= 0.8 && line.boldShare <= 0.2) ||
    (prev.boldShare <= 0.2 && line.boldShare >= 0.8)
  ) {
    return true;
  }
  if (delta <= 0 || delta > 1.4 * Math.max(flow.pitch, prev.fontSize)) return true;

  const text = piecesText(line.pieces);
  if (BULLET.test(text)) return true;
  const inList = BULLET.test(piecesText(block[0]!.pieces));

  // First-line indent: this line is indented while the previous one wasn't.
  const indent = 0.6 * line.fontSize;
  if (
    !inList &&
    line.bbox.left - flow.flowLeft > indent &&
    prev.bbox.left - flow.flowLeft <= indent &&
    line.bbox.right > flow.flowRight - 0.25 * (flow.flowRight - flow.flowLeft)
  ) {
    return true;
  }

  // The previous line stopped short at the end of a sentence.
  const short = prev.bbox.right < flow.flowRight - 0.12 * (flow.flowRight - flow.flowLeft);
  return short && SENTENCE_END.test(piecesText(prev.pieces).trim());
}

function makeBlock(
  lines: Line[],
  page: { width: number; height: number },
  pitch: number,
): PageBlock {
  const bbox = lines.map((l) => l.bbox).reduce(unionBBox);
  const zone =
    bbox.bottom <= MARGIN_ZONE * page.height
      ? "header"
      : bbox.top >= (1 - MARGIN_ZONE) * page.height
        ? "footer"
        : "body";
  const { boldShare: _b, monoShare: _m, ...style } = dominantStyle(lines);
  const base = { bbox, ...style, lineCount: lines.length, zone } as const;

  const figure = lines[0]!.figure;
  if (figure !== undefined) {
    return { ...base, kind: "figure", text: "", marks: [], listItem: false, figureIndex: figure };
  }

  if (isCode(lines[0]!)) {
    return { ...base, kind: "code", text: codeText(lines, pitch), marks: [], listItem: false };
  }

  let pieces: Piece[] = [];
  for (const line of lines) pieces = joinPieces(pieces, collapseWhitespace(line.pieces));
  const { text, marks } = toMarkedText(pieces);
  return { ...base, kind: "text", text, marks, listItem: BULLET.test(text) };
}

/**
 * A code listing's text: one line per line, indentation rebuilt from each
 * line's x position, blank lines where the listing had vertical gaps.
 */
function codeText(lines: Line[], pitch: number): string {
  const left = Math.min(...lines.map((l) => l.bbox.left));
  const charWidth = median(lines.map((l) => l.charWidth)) || 6;
  const out: string[] = [];
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    if (prev) {
      const gaps = Math.round((line.baseline - prev.baseline) / Math.max(pitch, line.fontSize)) - 1;
      for (let g = 0; g < Math.min(Math.max(gaps, 0), 2); g++) out.push("");
    }
    const indent = Math.max(0, Math.round((line.bbox.left - left) / charWidth));
    out.push(" ".repeat(indent) + piecesText(trimEnds(line.pieces)));
  });
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Document assembly

/** Margin text with numbers removed, so "Chapter 3 · 41" matches "Chapter 3 · 42". */
function marginKey(text: string): string {
  return text.toLowerCase().replace(/\d+/g, " ").replace(/\s+/g, " ").trim();
}

/** Texts that appear in the header/footer zone on many pages. */
function repeatedMarginTexts(pages: Array<{ blocks: PageBlock[] }>): Set<string> {
  const counts = new Map<string, number>();
  for (const page of pages) {
    const seen = new Set<string>();
    for (const b of page.blocks) {
      if (b.zone === "body" || b.kind !== "text") continue;
      seen.add(marginKey(b.text));
    }
    for (const key of seen) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const min = Math.max(2, Math.ceil(0.3 * pages.length));
  return new Set([...counts].filter(([, n]) => n >= min).map(([key]) => key));
}

const PAGE_NUMBER = /^(?:page\s*)?(?:\d{1,4}|[ivxlcdm]{1,7})(?:\s*(?:of|\/)\s*\d{1,4})?$/i;

function isMarginNoise(b: PageBlock, repeated: Set<string>): boolean {
  if (b.zone === "body" || b.kind !== "text") return false;
  const text = b.text.trim();
  return PAGE_NUMBER.test(text) || repeated.has(marginKey(text));
}

/** Font size covering the most characters: the body text size. */
function bodyFontSize(blocks: PageBlock[]): number {
  const tally = new Map<number, number>();
  for (const b of blocks) {
    const size = Math.round(b.fontSize * 2) / 2;
    tally.set(size, (tally.get(size) ?? 0) + b.text.length);
  }
  let best = 0;
  let bestN = -1;
  for (const [size, n] of tally) if (n > bestN) [best, bestN] = [size, n];
  return best || 10;
}

/**
 * Heading detection: short blocks that are clearly larger than body text,
 * or bold at body size. Levels 1–3 follow font size, largest first.
 */
function headingLevels(blocks: PageBlock[], bodySize: number) {
  const isHeading = (b: PageBlock) => {
    if (b.zone !== "body" || b.kind !== "text") return false;
    const text = b.text.trim();
    if (text.length === 0 || text.length > 200 || b.lineCount > 3) return false;
    if (CAPTION.test(text)) return false;
    if (b.fontSize >= 1.15 * bodySize) return true;
    return b.weight >= 600 && text.length <= 120 && b.lineCount <= 2 && !/[.,;]$/.test(text);
  };
  const sizes = [
    ...new Set(blocks.filter(isHeading).map((b) => Math.round(b.fontSize * 2) / 2)),
  ].sort((a, b) => b - a);
  return (b: PageBlock): 1 | 2 | 3 | null => {
    if (!isHeading(b)) return null;
    const rank = sizes.indexOf(Math.round(b.fontSize * 2) / 2);
    return Math.min(rank + 1, 3) as 1 | 2 | 3;
  };
}

/** A paragraph cut by a column/page break continues in the next block. */
function continuesParagraph(prev: string, next: string): boolean {
  const end = prev.trim();
  const start = next.trim();
  if (/[\p{L}]-$/u.test(end)) return /^\p{Ll}/u.test(start);
  if (SENTENCE_END.test(end)) return false;
  return /^\p{Ll}/u.test(start);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
