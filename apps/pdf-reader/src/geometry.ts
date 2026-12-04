import type { BBox, Point, Quad } from "./types.ts";

/** 2D affine transform as [a, b, c, d, e, f] (PDF / pdf.js convention). */
export type Transform = readonly [number, number, number, number, number, number];

export function applyTransform(m: Transform, x: number, y: number): Point {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

export function multiplyTransforms(a: Transform, b: Transform): Transform {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/**
 * Build the oriented text quad from a pdf.js text item.
 *
 * `itemTransform` is the item's text matrix in PDF user space.
 * `viewportTransform` is `viewport.transform` from `page.getViewport({ scale })`.
 * The product maps local glyph space into top-left viewport coordinates.
 *
 * Local space: origin at the glyph baseline start; x along advance;
 * y up toward the font ascent (PDF text space). After the viewport
 * transform (which flips y), the result is top-left, y down.
 */
export function textItemGeometry(opts: {
  itemTransform: Transform;
  viewportTransform: Transform;
  width: number;
  ascent: number;
  descent: number;
}): {
  quad: Quad;
  baseline: Point;
  fontSize: number;
  angleDeg: number;
  bbox: BBox;
} {
  const m = multiplyTransforms(opts.viewportTransform, opts.itemTransform);
  const fontSize = Math.hypot(m[2], m[3]);
  const angleDeg = (Math.atan2(m[1], m[0]) * 180) / Math.PI;

  const origin: Point = { x: m[4], y: m[5] };
  // yAxis includes font size — ascent/descent fractions scale against it.
  const yAxis: Point = { x: m[2], y: m[3] };

  // item.width is already the advance in PDF user space (points). Scale it by
  // the viewport's x-axis length so it lands in viewport coordinates. Do NOT
  // multiply by the text-matrix x column (that would bake font size in twice).
  const viewportXScale = Math.hypot(opts.viewportTransform[0], opts.viewportTransform[1]);
  const advance = opts.width * (viewportXScale || 1);
  const xLen = Math.hypot(m[0], m[1]) || 1;
  const xUnit: Point = { x: m[0] / xLen, y: m[1] / xLen };

  const ascentFrac = Number.isFinite(opts.ascent) ? opts.ascent : 0.8;
  const descentFrac = Number.isFinite(opts.descent) ? opts.descent : -0.2;

  const ll: Point = {
    x: origin.x + yAxis.x * descentFrac,
    y: origin.y + yAxis.y * descentFrac,
  };
  const lr: Point = {
    x: origin.x + xUnit.x * advance + yAxis.x * descentFrac,
    y: origin.y + xUnit.y * advance + yAxis.y * descentFrac,
  };
  const ur: Point = {
    x: origin.x + xUnit.x * advance + yAxis.x * ascentFrac,
    y: origin.y + xUnit.y * advance + yAxis.y * ascentFrac,
  };
  const ul: Point = {
    x: origin.x + yAxis.x * ascentFrac,
    y: origin.y + yAxis.y * ascentFrac,
  };

  const quad: Quad = [ll, lr, ur, ul];
  return {
    quad,
    baseline: origin,
    fontSize,
    angleDeg,
    bbox: bboxFromQuad(quad),
  };
}

export function bboxFromQuad(quad: Quad): BBox {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

export function unionBBox(a: BBox, b: BBox): BBox {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/** Axis-aligned hull of several quads, returned as a top-left-space quad. */
export function hullQuad(quads: Quad[]): Quad {
  const bbox = quads.map(bboxFromQuad).reduce((acc, b) => unionBBox(acc, b));
  return [
    { x: bbox.left, y: bbox.bottom },
    { x: bbox.right, y: bbox.bottom },
    { x: bbox.right, y: bbox.top },
    { x: bbox.left, y: bbox.top },
  ];
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}

export function isHorizontal(angleDeg: number, tol = 15): boolean {
  const a = Math.abs(normalizeAngle(angleDeg));
  return a <= tol || a >= 180 - tol;
}
