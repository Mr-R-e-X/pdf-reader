import { useCallback, useState } from "react";

export type ReaderTheme = "light" | "sepia" | "linen" | "night";
export type ReaderTypeface =
  | "literata"
  | "georgia"
  | "atkinson"
  | "dm-sans"
  | "eb-garamond"
  | "plex-sans";
export type ReaderSpacing = "compact" | "comfort" | "airy";
export type ReaderWidth = "narrow" | "medium" | "wide";

export type ReaderSettings = {
  version: 2;
  mode: "paged" | "scroll";
  theme: ReaderTheme;
  typeface: ReaderTypeface;
  /** px */
  fontSize: number;
  spacing: ReaderSpacing;
  width: ReaderWidth;
  /** Drop cap on the first paragraph of each chapter. */
  dropCap: boolean;
  /** Outline pane open on wide screens. */
  outlineOpen: boolean;
};

export const FONT_SIZES = [14, 15, 16, 17, 18, 19, 20, 21, 23, 26, 29, 32];

export const THEMES: Array<{ value: ReaderTheme; label: string }> = [
  { value: "light", label: "Paper" },
  { value: "sepia", label: "Sepia" },
  { value: "linen", label: "Linen" },
  { value: "night", label: "Night" },
];

export const TYPEFACES: Array<{ value: ReaderTypeface; label: string; family: string }> = [
  { value: "literata", label: "Literata", family: '"Literata", Georgia, serif' },
  { value: "georgia", label: "Georgia", family: 'Georgia, "Times New Roman", serif' },
  { value: "eb-garamond", label: "Garamond", family: '"EB Garamond", Garamond, Georgia, serif' },
  {
    value: "atkinson",
    label: "Atkinson",
    family: '"Atkinson Hyperlegible", system-ui, sans-serif',
  },
  { value: "dm-sans", label: "DM Sans", family: '"DM Sans", system-ui, sans-serif' },
  { value: "plex-sans", label: "Plex Sans", family: '"IBM Plex Sans", system-ui, sans-serif' },
];

export const LINE_HEIGHT: Record<ReaderSpacing, number> = {
  compact: 1.4,
  comfort: 1.6,
  airy: 1.85,
};

/** Text column width (the "measure"). */
export const MEASURE: Record<ReaderWidth, string> = {
  narrow: "30em",
  medium: "36em",
  wide: "44em",
};

const STORAGE_KEY = "pdf-reader:reader-settings:v2";
const V1_STORAGE_KEY = "pdf-reader:reader-settings";

export const DEFAULT_SETTINGS: ReaderSettings = {
  version: 2,
  mode: "paged",
  theme: "sepia",
  typeface: "literata",
  fontSize: 19,
  spacing: "comfort",
  width: "medium",
  dropCap: true,
  outlineOpen: false,
};

export function typefaceFamily(typeface: ReaderTypeface) {
  return TYPEFACES.find((t) => t.value === typeface)?.family ?? TYPEFACES[0]!.family;
}

/** Reader display settings, remembered per browser. */
export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(loadSettings);
  const update = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable (private mode): settings just won't persist.
      }
      return next;
    });
  }, []);
  return [settings, update] as const;
}

function loadSettings(): ReaderSettings {
  try {
    const saved = readJson(STORAGE_KEY);
    if (saved) return sanitize(saved);
    const v1 = readJson(V1_STORAGE_KEY);
    if (v1) {
      const migrated = sanitize(migrateV1(v1));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    // Unreadable storage: fall back to defaults.
  }
  return DEFAULT_SETTINGS;
}

function readJson(key: string): Record<string, unknown> | null {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const value = JSON.parse(raw) as unknown;
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

/** Settings saved by the first reader (theme/font/lineHeight/margin). */
function migrateV1(v1: Record<string, unknown>): Record<string, unknown> {
  const lineHeight = Number(v1.lineHeight);
  return {
    mode: v1.mode,
    theme: v1.theme === "dark" ? "night" : v1.theme,
    typeface: v1.font === "sans" ? "dm-sans" : "literata",
    fontSize: v1.fontSize,
    spacing: lineHeight <= 1.45 ? "compact" : lineHeight >= 1.8 ? "airy" : "comfort",
    // A wide margin meant a narrow text column, and vice versa.
    width: v1.margin === "wide" ? "narrow" : v1.margin === "narrow" ? "wide" : "medium",
  };
}

function sanitize(raw: Record<string, unknown>): ReaderSettings {
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  const d = DEFAULT_SETTINGS;
  return {
    version: 2,
    mode: pick(raw.mode, ["paged", "scroll"], d.mode),
    theme: pick(raw.theme, ["light", "sepia", "linen", "night"], d.theme),
    typeface: pick(
      raw.typeface,
      TYPEFACES.map((t) => t.value),
      d.typeface,
    ),
    fontSize: FONT_SIZES.includes(Number(raw.fontSize)) ? Number(raw.fontSize) : d.fontSize,
    spacing: pick(raw.spacing, ["compact", "comfort", "airy"], d.spacing),
    width: pick(raw.width, ["narrow", "medium", "wide"], d.width),
    dropCap: typeof raw.dropCap === "boolean" ? raw.dropCap : d.dropCap,
    outlineOpen: typeof raw.outlineOpen === "boolean" ? raw.outlineOpen : d.outlineOpen,
  };
}
