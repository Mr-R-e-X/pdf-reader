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

export type ParsedPage = {
  pageNumber: number;
  width: number;
  height: number;
  rotation: number;
  runs: TextRun[];
  words: TextCell[];
  lines: TextCell[];
};

export type ParsedDocument = {
  pageCount: number;
  pages: ParsedPage[];
};
