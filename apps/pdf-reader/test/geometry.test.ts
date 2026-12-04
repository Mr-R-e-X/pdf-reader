import { describe, expect, test } from "bun:test";
import { multiplyTransforms, textItemGeometry, type Transform } from "../src/geometry.ts";

describe("textItemGeometry", () => {
  test("upright text on letter page maps into top-left space", () => {
    // PDF user space: font 18pt at (72, 720) on 612×792 page.
    const itemTransform: Transform = [18, 0, 0, 18, 72, 720];
    // pdf.js viewport scale 1: flip y about page height.
    const viewportTransform: Transform = [1, 0, 0, -1, 0, 792];

    const geom = textItemGeometry({
      itemTransform,
      viewportTransform,
      width: 41, // PDF-point advance of "Hello"
      ascent: 0.718,
      descent: -0.207,
    });

    expect(geom.fontSize).toBeCloseTo(18, 5);
    expect(geom.angleDeg).toBeCloseTo(0, 5);
    expect(geom.baseline.x).toBeCloseTo(72, 5);
    expect(geom.baseline.y).toBeCloseTo(72, 5); // 792 - 720

    expect(geom.bbox.left).toBeCloseTo(72, 1);
    expect(geom.bbox.right).toBeCloseTo(72 + 41, 1);
    // Ascent goes toward smaller y in top-left space.
    expect(geom.bbox.top).toBeLessThan(geom.baseline.y);
    expect(geom.bbox.bottom).toBeGreaterThan(geom.baseline.y);
  });

  test("multiplyTransforms matches pdf.js Util.transform order", () => {
    const a: Transform = [1, 0, 0, -1, 0, 792];
    const b: Transform = [12, 0, 0, 12, 100, 200];
    const m = multiplyTransforms(a, b);
    expect(m[0]).toBe(12);
    expect(m[3]).toBe(-12);
    expect(m[4]).toBe(100);
    expect(m[5]).toBe(792 - 200);
  });
});
