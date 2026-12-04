/**
 * Read weight and slant out of a PDF font name.
 *
 * Port of Docling's parse_font_style rules (docling/utils/font_style.py):
 * strip subset prefix, match whole tokens / separator-delimited abbreviations,
 * stay conservative (unknown rather than guessing).
 */

export const REGULAR_WEIGHT = 400;

const SUBSET_PREFIX = /^[A-Z]{6}\+/;
const SEPARATORS = /[-_,+ ]+/;
const TOKENS = /[A-Z]+(?![a-z])|[A-Z][a-z]+|[a-z]+|\d+/g;

const WEIGHT_TOKENS: Record<string, number> = {
  thin: 100,
  hairline: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  book: REGULAR_WEIGHT,
  normal: REGULAR_WEIGHT,
  plain: REGULAR_WEIGHT,
  regular: REGULAR_WEIGHT,
  roman: REGULAR_WEIGHT,
  medium: 500,
  demi: 600,
  demibold: 600,
  semi: 600,
  semibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  fat: 900,
  heavy: 900,
  poster: 900,
  ultra: 900,
};

const ITALIC_TOKENS = new Set(["italic", "ital", "inclined", "kursiv", "oblique", "slanted"]);

const WEIGHT_MODIFIERS: Record<string, Record<string, number>> = {
  semi: { bold: 600, light: 350 },
  demi: { bold: 600, light: 350 },
  extra: { bold: 800, light: 200, black: 900 },
  ultra: { bold: 800, light: 200, black: 900 },
  x: { bold: 800, light: 200 },
};

/** Abbreviations honored only as a complete separator-delimited part. */
const PART_ABBREVIATIONS: Record<string, { weight: number | null; italic: boolean | null }> = {
  b: { weight: 700, italic: null },
  bd: { weight: 700, italic: null },
  bi: { weight: 700, italic: true },
  bdit: { weight: 700, italic: true },
  blk: { weight: 900, italic: null },
  i: { weight: null, italic: true },
  ita: { weight: null, italic: true },
  it: { weight: null, italic: true },
  lt: { weight: 300, italic: null },
  md: { weight: 500, italic: null },
  obl: { weight: null, italic: true },
  reg: { weight: REGULAR_WEIGHT, italic: null },
  rg: { weight: REGULAR_WEIGHT, italic: null },
  rom: { weight: REGULAR_WEIGHT, italic: null },
  sb: { weight: 600, italic: null },
};

export type ParsedFontStyle = {
  weight: number;
  italic: boolean;
  /** False when the name carried no recognizable style. */
  known: boolean;
};

const styleCache = new Map<string, ParsedFontStyle>();

export function parseFontStyle(fontName: string): ParsedFontStyle {
  const cached = styleCache.get(fontName);
  if (cached) return cached;

  const name = (fontName || "").replace(/^\//, "").replace(SUBSET_PREFIX, "");
  if (!name) {
    const empty: ParsedFontStyle = {
      weight: REGULAR_WEIGHT,
      italic: false,
      known: false,
    };
    styleCache.set(fontName, empty);
    return empty;
  }

  let weight: number | null = null;
  let italic: boolean | null = null;

  for (const part of name.split(SEPARATORS)) {
    if (!part) continue;

    const abbreviation = PART_ABBREVIATIONS[part.toLowerCase()];
    if (abbreviation) {
      if (abbreviation.weight !== null) weight = abbreviation.weight;
      if (abbreviation.italic !== null) italic = abbreviation.italic;
      continue;
    }

    const tokens = [...part.matchAll(TOKENS)].map((m) => m[0]!.toLowerCase());
    let index = 0;
    while (index < tokens.length) {
      const token = tokens[index]!;
      const modifier = WEIGHT_MODIFIERS[token];
      if (modifier && index + 1 < tokens.length) {
        const combined = modifier[tokens[index + 1]!];
        if (combined !== undefined) {
          weight = combined;
          index += 2;
          continue;
        }
      }
      if (token in WEIGHT_TOKENS) {
        weight = WEIGHT_TOKENS[token]!;
      } else if (ITALIC_TOKENS.has(token)) {
        italic = true;
      }
      index += 1;
    }
  }

  const result: ParsedFontStyle =
    weight === null && italic === null
      ? { weight: REGULAR_WEIGHT, italic: false, known: false }
      : {
          weight: weight ?? REGULAR_WEIGHT,
          italic: Boolean(italic),
          known: true,
        };

  styleCache.set(fontName, result);
  return result;
}

export function weightClass(weight: number): number {
  if (weight >= 700) return 2;
  if (weight >= 500) return 1;
  return 0;
}
