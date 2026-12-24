/**
 * Draw the launcher icon, the adaptive icon's foreground and the splash
 * mark: a page with a ribbon bookmark, in the app's paper and ink colors.
 * Run once (`bun scripts/make-icons.ts`); the PNGs are committed.
 */
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const PAPER = "#F2EBDD";
const INK = "#2B2622";
const RIBBON = "#B5543C";
const out = join(import.meta.dir, "..", "assets");

/** The mark, centred in a `size` square, `scale` of it wide. */
function drawMark(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  size: number,
  scale: number,
) {
  const w = size * scale * 0.72;
  const h = size * scale;
  const x = (size - w) / 2;
  const y = (size - h) / 2;
  const r = w * 0.08;
  // The page.
  ctx.fillStyle = "#FFFDF8";
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, size * 0.022);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.stroke();
  // Lines of text.
  ctx.fillStyle = INK;
  const left = x + w * 0.16;
  const lineH = h * 0.045;
  for (let i = 0; i < 6; i++) {
    const top = y + h * (0.3 + i * 0.1);
    const len = w * (i === 5 ? 0.38 : i % 2 ? 0.6 : 0.68);
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.roundRect(left, top, len, lineH, lineH / 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // The ribbon.
  const rw = w * 0.16;
  const rx = x + w * 0.66;
  ctx.fillStyle = RIBBON;
  ctx.beginPath();
  ctx.moveTo(rx, y - h * 0.02);
  ctx.lineTo(rx + rw, y - h * 0.02);
  ctx.lineTo(rx + rw, y + h * 0.3);
  ctx.lineTo(rx + rw / 2, y + h * 0.24);
  ctx.lineTo(rx, y + h * 0.3);
  ctx.closePath();
  ctx.fill();
}

function png(size: number, background: string | null, scale: number, file: string) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
  }
  drawMark(ctx, size, scale);
  writeFileSync(join(out, file), canvas.toBuffer("image/png"));
  console.log("wrote", file);
}

png(1024, PAPER, 0.62, "icon.png");
// Adaptive icons crop to the middle ~66%: keep the mark well inside it.
png(1024, null, 0.42, "adaptive-icon.png");
png(512, null, 0.6, "splash.png");
