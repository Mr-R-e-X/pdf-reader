import { describe, expect, test } from "bun:test";
import { parseFontStyle, weightClass } from "../src/fonts.ts";

describe("parseFontStyle", () => {
  test("Helvetica-Bold", () => {
    expect(parseFontStyle("Helvetica-Bold")).toEqual({
      weight: 700,
      italic: false,
      known: true,
    });
  });

  test("subset prefix + Bd abbreviation", () => {
    expect(parseFontStyle("NKDKGK+HelveticaNeueLTPro-Bd")).toEqual({
      weight: 700,
      italic: false,
      known: true,
    });
  });

  test("Times-Italic", () => {
    expect(parseFontStyle("Times-Italic")).toEqual({
      weight: 400,
      italic: true,
      known: true,
    });
  });

  test("Bookman family name is unknown (not a weight token)", () => {
    // [A-Z][a-z]+ matches "Bookman" as one token — not in the weight table.
    expect(parseFontStyle("Bookman")).toEqual({
      weight: 400,
      italic: false,
      known: false,
    });
  });

  test("bare resource key /F1 is unknown", () => {
    expect(parseFontStyle("/F1")).toEqual({
      weight: 400,
      italic: false,
      known: false,
    });
  });

  test("HelveticaNeueLTPro does not treat LT as light", () => {
    const style = parseFontStyle("HelveticaNeueLTPro");
    expect(style.weight).toBe(400);
    expect(style.italic).toBe(false);
    expect(style.known).toBe(false);
  });

  test("leading slash stripped", () => {
    expect(parseFontStyle("/Helvetica-BoldOblique")).toEqual({
      weight: 700,
      italic: true,
      known: true,
    });
  });

  test("SemiBold combined modifier", () => {
    expect(parseFontStyle("Inter-SemiBold")).toEqual({
      weight: 600,
      italic: false,
      known: true,
    });
  });

  test("weightClass buckets", () => {
    expect(weightClass(300)).toBe(0);
    expect(weightClass(400)).toBe(0);
    expect(weightClass(500)).toBe(1);
    expect(weightClass(600)).toBe(1);
    expect(weightClass(700)).toBe(2);
  });
});
