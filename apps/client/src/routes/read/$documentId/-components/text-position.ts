import type { TextPosition } from "@/lib/api";

/**
 * Text positions are (block seq, character offset). They don't depend on
 * layout, so highlights, bookmarks and the saved reading position survive
 * any font size, theme, mode or window size.
 */

/** The block element a DOM point belongs to. */
export function blockElementOf(node: Node | null): HTMLElement | null {
  const el = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
  return el?.closest<HTMLElement>("[data-seq]") ?? null;
}

/**
 * Map a DOM boundary point (as found in a Range or Selection) to a text
 * position. Points between blocks snap to the nearest block edge.
 */
export function positionOf(
  root: HTMLElement,
  node: Node,
  offset: number,
  edge: "start" | "end",
): TextPosition | null {
  const block = blockElementOf(node);
  if (block && root.contains(block)) {
    const range = document.createRange();
    range.setStart(block, 0);
    range.setEnd(node, offset);
    return { seq: Number(block.dataset.seq), offset: range.toString().length };
  }

  // Boundary sits on a container between blocks: use the adjacent block.
  if (!root.contains(node)) return null;
  const blocks = [...root.querySelectorAll<HTMLElement>("[data-seq]")];
  const point = document.createRange();
  point.setStart(node, offset);
  const comparePoint = (el: HTMLElement) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return point.compareBoundaryPoints(Range.START_TO_START, r);
  };
  if (edge === "start") {
    const next = blocks.find((el) => comparePoint(el) <= 0);
    return next ? { seq: Number(next.dataset.seq), offset: 0 } : null;
  }
  const prev = [...blocks].reverse().find((el) => comparePoint(el) > 0);
  return prev ? { seq: Number(prev.dataset.seq), offset: prev.textContent?.length ?? 0 } : null;
}

/** A Range covering `length` characters from a text position (collapsed if 0). */
export function rangeAt(root: HTMLElement, position: TextPosition, length = 0): Range | null {
  const block = root.querySelector<HTMLElement>(`[data-seq="${position.seq}"]`);
  if (!block) return null;
  const start = locate(block, position.offset);
  if (!start) return null;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  const end = length > 0 ? locate(block, position.offset + length) : null;
  if (end) range.setEnd(end.node, end.offset);
  else range.collapse(true);
  return range;
}

/** The text node and offset holding character `offset` of a block. */
function locate(block: HTMLElement, offset: number): { node: Node; offset: number } | null {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let last: Text | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (remaining <= node.length) return { node, offset: remaining };
    remaining -= node.length;
    last = node;
  }
  return last ? { node: last, offset: last.length } : { node: block, offset: 0 };
}

/** First client rect of the character at a position (or of the block). */
export function rectAt(root: HTMLElement, position: TextPosition): DOMRect | null {
  const block = root.querySelector<HTMLElement>(`[data-seq="${position.seq}"]`);
  if (!block) return null;
  const length = block.textContent?.length ?? 0;
  if (length === 0) return block.getBoundingClientRect();
  const offset = Math.min(position.offset, length - 1);
  const range = rangeAt(root, { seq: position.seq, offset }, 1);
  const rects = range ? [...range.getClientRects()].filter((r) => r.width > 0 || r.height > 0) : [];
  return rects[0] ?? block.getBoundingClientRect();
}

/**
 * Smallest index in [lo, hi] for which `test` is true, assuming `test` is
 * monotonic (false…false, true…true). Returns hi + 1 if none.
 */
export function lowerBound(lo: number, hi: number, test: (i: number) => boolean): number {
  let left = lo;
  let right = hi + 1;
  while (left < right) {
    const mid = (left + right) >> 1;
    if (test(mid)) right = mid;
    else left = mid + 1;
  }
  return left;
}
