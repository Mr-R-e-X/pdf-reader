/** A point in top-left PDF-point space (y down). */
export type Point = {
  x: number;
  y: number;
};

/** Axis-aligned box in top-left PDF-point space. */
export type BBox = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/**
 * Oriented quad: lower-left, lower-right, upper-right, upper-left
 * in writing-direction terms of the text run (baseline-relative),
 * expressed in top-left PDF-point space.
 */
export type Quad = [Point, Point, Point, Point];

export type TextDirection = "ltr" | "rtl" | "ttb";

export type Baseline = {
  x: number;
  y: number;
};

export type FontStyle = {
  fontName: string;
  fontSize: number;
  weight: number;
  italic: boolean;
  styleKnown: boolean;
};

/** One pdf.js text item — ground-truth glyph box. */
export type TextRun = FontStyle & {
  text: string;
  quad: Quad;
  bbox: BBox;
  baseline: Baseline;
  direction: TextDirection;
  angleDeg: number;
  hasEol: boolean;
  /** True when the box was approximated by splitting a run (intra-run words). */
  approximate?: boolean;
};

/** A clustered word or line. */
export type TextCell = FontStyle & {
  text: string;
  bbox: BBox;
  quad: Quad;
  baseline: Baseline;
  approximate?: boolean;
};

/** Inline style over a character range of a block's text (end exclusive). */
export type TextMark = { from: number; to: number; style: "bold" | "italic" | "code" };

/** A figure (drawing, chart, image, table grid) rendered to PNG. */
export type PageFigure = {
  /** Position among this page's figures. */
  index: number;
  bbox: BBox;
  /** PNG size in pixels. */
  width: number;
  height: number;
  /** Base64-encoded PNG. */
  png: string;
};

/** A block on one page, in reading order (see `layoutPage`). */
export type PageBlock = {
  /**
   * "code": monospace lines, text keeps line breaks and indentation.
   * "entry": one entry of an index or table of contents.
   */
  kind: "text" | "code" | "figure" | "entry";
  text: string;
  marks: TextMark[];
  bbox: BBox;
  fontSize: number;
  weight: number;
  italic: boolean;
  lineCount: number;
  /** Starts with a bullet or list number. */
  listItem: boolean;
  /** Where the block sits: page margins hold running headers/footers. */
  zone: "header" | "body" | "footer";
  /** For figure blocks: index into the page's `figures`. */
  figureIndex?: number;
  /** For entry blocks: nesting depth. */
  level?: 1 | 2 | 3;
  /** Left edges (PDF points): the text column, the first line and the second line. */
  indent?: { column: number; first: number; hanging?: number };
};

/** A block of the whole document, ready for a reflowable reader. */
export type ReadingBlock = {
  /** Position in the document; stable anchor for bookmarks/highlights. */
  seq: number;
  kind: "heading" | "paragraph" | "list-item" | "code" | "figure" | "caption" | "entry";
  /** Heading level, 1 (largest) to 3; for index/contents entries, nesting depth. */
  level?: 1 | 2 | 3;
  /** Plain text; code keeps "\n" and indentation; figures have "". */
  text: string;
  /** Bold/italic/code ranges within `text`. */
  marks?: TextMark[];
  /** For figures: which page figure, and its pixel size. */
  figure?: { page: number; index: number; width: number; height: number };
  pageStart: number;
  pageEnd: number;
};

export type ParsedPage = {
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
  runs: TextRun[];
  words: TextCell[];
  lines: TextCell[];
  /** Reading-ordered blocks for reflowable display. */
  blocks: PageBlock[];
  /** Figures found on the page, rendered to PNG. */
  figures: PageFigure[];
};

export type ParsedDocument = {
  pageCount: number;
  pages: ParsedPage[];
};
