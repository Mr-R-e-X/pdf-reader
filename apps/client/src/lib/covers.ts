/**
 * Cover colors a reader can pick. These are stored per document as hex, so
 * they're plain values rather than theme tokens. The first eight match the
 * generated covers (`--cover-1…8` in theme.css).
 */
export const COVER_SWATCHES: Array<{ hex: string; name: string }> = [
  { hex: "#3b4a3d", name: "Forest" },
  { hex: "#6e2e2a", name: "Oxblood" },
  { hex: "#2f3b52", name: "Navy" },
  { hex: "#4f3a4c", name: "Plum" },
  { hex: "#b88a3e", name: "Ochre" },
  { hex: "#5a4636", name: "Walnut" },
  { hex: "#7c8a6e", name: "Sage" },
  { hex: "#8a5a3c", name: "Rust" },
  { hex: "#33291f", name: "Ink" },
  { hex: "#e7dcc8", name: "Parchment" },
];

/** True when dark text reads better than light text on this color. */
export function isLightColor(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255);
  // Contrast against near-white vs. near-black text; pick the stronger.
  return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05);
}
