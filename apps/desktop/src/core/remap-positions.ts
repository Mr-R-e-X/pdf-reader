import { all, get, run, type Db } from "./db.ts";

type Position = { seq: number; offset: number };
type BlockText = { seq: number; text: string; pageStart: number; pageEnd: number };

/** Characters compared to recognize a place in the text, longest first. */
const ANCHOR_LENGTHS = [80, 40, 16];
/** Characters to skip when the text right at a position is gone (e.g. a page footer). */
const ANCHOR_SKIPS = [0, 25, 80, 200];

/** The document's letters and digits in reading order, and where each one sits. */
type TextIndex = { chars: string; at: Position[]; blocks: BlockText[] };

export function readTextIndex(db: Db, documentId: string): TextIndex {
  const blocks = all<BlockText>(
    db,
    `SELECT seq, text, page_start AS pageStart, page_end AS pageEnd
     FROM document_blocks WHERE document_id = ? ORDER BY seq`,
    documentId,
  );
  const at: Position[] = [];
  let chars = "";
  for (const { seq, text } of blocks) {
    // Spaces and punctuation are left out: joining lines changes them. Case is
    // folded one UTF-16 unit at a time, so offsets stay those of the text.
    let kept = "";
    for (let offset = 0; offset < text.length; offset++) {
      if (!/[\p{L}\p{N}]/u.test(text[offset]!)) continue;
      const lower = text[offset]!.toLowerCase();
      kept += lower.length === 1 ? lower : text[offset]!;
      at.push({ seq, offset });
    }
    chars += kept;
  }
  return { chars, at, blocks };
}

/** Index of the first character at or after a position. */
function indexOf(index: TextIndex, { seq, offset }: Position): number {
  let lo = 0;
  let hi = index.at.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const p = index.at[mid]!;
    if (p.seq < seq || (p.seq === seq && p.offset < offset)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Range of characters on PDF pages `from`–`to`. */
function pageSpan(index: TextIndex, from: number, to: number): [number, number] {
  const inside = index.blocks.filter((b) => b.pageEnd >= from && b.pageStart <= to);
  if (inside.length === 0) return [0, 0];
  return [
    indexOf(index, { seq: inside[0]!.seq, offset: 0 }),
    indexOf(index, { seq: inside[inside.length - 1]!.seq + 1, offset: 0 }),
  ];
}

/** Find where a position of the old text is in the new text of the same PDF. */
function mapPosition(before: TextIndex, after: TextIndex, position: Position): number | null {
  const block = before.blocks.find((b) => b.seq === position.seq);
  if (!block) return null;
  const start = indexOf(before, position);
  const [from, to] = pageSpan(after, block.pageStart - 1, block.pageEnd + 1);
  // Several matches ("Summary"): the one about as far into those pages.
  const [oldFrom, oldTo] = pageSpan(before, block.pageStart - 1, block.pageEnd + 1);
  const expected = from + ((start - oldFrom) / Math.max(1, oldTo - oldFrom)) * (to - from);
  for (const length of ANCHOR_LENGTHS) {
    for (const skip of ANCHOR_SKIPS) {
      const anchor = before.chars.slice(start + skip, start + skip + length);
      if (anchor.length < Math.min(length, 16)) continue;
      const found = nearest(after.chars, anchor, from, to, expected);
      if (found !== null) return found;
    }
  }
  return null;
}

function nearest(chars: string, anchor: string, from: number, to: number, expected: number) {
  let best: number | null = null;
  for (let i = chars.indexOf(anchor, from); i >= 0 && i < to; i = chars.indexOf(anchor, i + 1)) {
    if (best === null || Math.abs(i - expected) < Math.abs(best - expected)) best = i;
  }
  return best;
}

/**
 * After a document's text was parsed again: move its reading position,
 * bookmarks and highlights from the old blocks (`before`) to the same words in
 * the new ones. Where the words can't be found, use the start of the same PDF
 * page, so nothing the reader saved is lost.
 */
export function remapPositions(db: Db, documentId: string, before: TextIndex, now: string) {
  const after = readTextIndex(db, documentId);
  if (after.blocks.length === 0) return;
  const lastSeq = after.blocks[after.blocks.length - 1]!.seq;

  const startOfPage = (seq: number): Position => {
    const page = before.blocks.find((b) => b.seq === seq)?.pageStart ?? 1;
    const block = after.blocks.find((b) => b.pageEnd >= page);
    return { seq: block?.seq ?? lastSeq, offset: 0 };
  };
  const map = (position: Position): Position => {
    const i = mapPosition(before, after, position);
    return (i === null ? undefined : after.at[i]) ?? startOfPage(position.seq);
  };

  const progress = get<Position>(
    db,
    `SELECT seq, "offset" FROM reading_progress WHERE document_id = ?`,
    documentId,
  );
  if (progress) {
    const { seq, offset } = map(progress);
    run(
      db,
      `UPDATE reading_progress SET seq = ?, "offset" = ? WHERE document_id = ?`,
      seq,
      offset,
      documentId,
    );
  }

  const bookmarks = all<{ id: string; seq: number }>(
    db,
    "SELECT id, seq FROM bookmarks WHERE document_id = ? ORDER BY seq",
    documentId,
  );
  // One bookmark per block: two that land on the same one take neighbors.
  // Out of the way first, so moved ones don't clash with those still to move.
  run(db, "UPDATE bookmarks SET seq = -1 - seq WHERE document_id = ?", documentId);
  const taken = new Set<number>();
  for (const { id, seq: old } of bookmarks) {
    let { seq } = map({ seq: old, offset: 0 });
    while (taken.has(seq)) seq++;
    if (seq > lastSeq) for (seq = lastSeq; taken.has(seq);) seq--;
    taken.add(seq);
    run(db, "UPDATE bookmarks SET seq = ?, updated_at = ? WHERE id = ?", seq, now, id);
  }

  const highlights = all<{
    id: string;
    startSeq: number;
    startOffset: number;
    endSeq: number;
    endOffset: number;
  }>(
    db,
    `SELECT id, start_seq AS startSeq, start_offset AS startOffset, end_seq AS endSeq,
       end_offset AS endOffset FROM highlights WHERE document_id = ?`,
    documentId,
  );
  for (const h of highlights) {
    const range = mapRange(
      before,
      after,
      { seq: h.startSeq, offset: h.startOffset },
      { seq: h.endSeq, offset: h.endOffset },
      startOfPage,
    );
    // `quote` stays as the reader marked it.
    run(
      db,
      `UPDATE highlights SET start_seq = ?, start_offset = ?, end_seq = ?, end_offset = ?,
         updated_at = ? WHERE id = ?`,
      range.start.seq,
      range.start.offset,
      range.end.seq,
      range.end.offset,
      now,
      h.id,
    );
  }
}

function mapRange(
  before: TextIndex,
  after: TextIndex,
  start: Position,
  end: Position,
  startOfPage: (seq: number) => Position,
): { start: Position; end: Position } {
  const from = indexOf(before, start);
  const length = indexOf(before, end) - from;
  const words = before.chars.slice(from, from + length);
  const first = mapPosition(before, after, start);
  if (first !== null && length > 0) {
    // The highlighted words themselves, at or next to the mapped start.
    const exact = nearest(after.chars, words, Math.max(0, first - 300), first + 300, first);
    const i = exact ?? first;
    // Changed inside (a footer dropped out of it, say): end where the end went.
    const mappedEnd = exact === null ? mapPosition(before, after, end) : null;
    const last =
      mappedEnd !== null && mappedEnd > i && mappedEnd <= i + length
        ? mappedEnd - 1
        : i + length - 1;
    const endAt = after.at[Math.min(last, after.at.length - 1)]!;
    return { start: after.at[i]!, end: { seq: endAt.seq, offset: endAt.offset + 1 } };
  }
  const at = startOfPage(start.seq);
  const text = after.blocks.find((b) => b.seq === at.seq)!.text;
  return { start: at, end: { seq: at.seq, offset: Math.min(text.length, Math.max(1, length)) } };
}
