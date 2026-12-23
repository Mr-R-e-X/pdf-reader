import type { BlockMeta, TextPosition } from "@/lib/api";

export type OutlineEntry = {
  seq: number;
  level: 1 | 2 | 3;
  text: string;
  pageStart: number;
  /** Last block of this section (before the next heading of any level). */
  endSeq: number;
  /** Words from this heading up to the next heading of the same or higher level. */
  words: number;
};

/**
 * Word counts and headings for a document, computed once. Positions are
 * converted to "words read so far", which drives percentages, the section
 * progress bar and minutes-left estimates.
 */
export type DocumentIndex = {
  outline: OutlineEntry[];
  /** wordsBefore[seq] = words in blocks 0..seq-1. Length blocks.length + 1. */
  wordsBefore: number[];
  totalWords: number;
};

/** Built from the outline (every block's size and headings), not the loaded text. */
export function buildIndex(blocks: BlockMeta[]): DocumentIndex {
  const wordsBefore = [0];
  for (const block of blocks) {
    wordsBefore.push(
      wordsBefore[wordsBefore.length - 1]! + (block.kind === "figure" ? 0 : block.words),
    );
  }
  const totalWords = wordsBefore[wordsBefore.length - 1]!;

  const headings = blocks.filter((b) => b.kind === "heading");
  const outline: OutlineEntry[] = headings.map((h, i) => {
    const level = (h.level ?? 3) as 1 | 2 | 3;
    const next = headings[i + 1];
    const endSeq = next ? next.seq - 1 : blocks.length - 1;
    const sectionEnd = headings.slice(i + 1).find((o) => (o.level ?? 3) <= level);
    const wordsEnd = sectionEnd ? sectionEnd.seq : blocks.length;
    return {
      seq: h.seq,
      level,
      text: (h.heading ?? "").trim(),
      pageStart: h.pageStart,
      endSeq,
      words: wordsBefore[wordsEnd]! - wordsBefore[h.seq]!,
    };
  });

  return { outline, wordsBefore, totalWords };
}

/** Chapters it takes for a document to read as a book (papers have one title). */
const BOOK_CHAPTERS = 3;

/**
 * Headings that start a new page in paged mode: every chapter (top-level
 * heading) and, in books, every main section inside a chapter (the highest
 * heading level that recurs under that chapter: "Audience of This Book" in
 * the Preface, "DBMS Architecture" in Chapter 1; a lone heading set larger
 * doesn't count, but breaks too). Headings directly above another heading
 * stay with it, so a run of them moves together; the run breaks once, before
 * its first heading. Index letters and contents parts don't break: the
 * entries under them would leave mostly empty pages.
 */
export function pageBreaks(blocks: BlockMeta[]): Set<number> {
  const isHeading = (b: BlockMeta | undefined) => b?.kind === "heading";
  const chapters = blocks.filter((b) => isHeading(b) && b.level === 1).length;
  const sectionsBreak = chapters >= BOOK_CHAPTERS;

  // Main section level of each chapter: the highest level used twice or more.
  const counts = new Map<number, number[]>();
  let chapter = -1;
  for (const b of blocks) {
    if (!isHeading(b)) continue;
    if (b.level === 1) chapter = b.seq;
    else if (chapter >= 0) {
      const perLevel = counts.get(chapter) ?? [0, 0, 0, 0];
      perLevel[b.level ?? 3]!++;
      counts.set(chapter, perLevel);
    }
  }
  const sectionLevel = new Map<number, number>();
  for (const [seq, perLevel] of counts) {
    const recurring = [2, 3].find((level) => perLevel[level]! >= 2);
    sectionLevel.set(seq, recurring ?? (perLevel[2]! > 0 ? 2 : 3));
  }

  const breaks = new Set<number>();
  chapter = -1;
  let runStart: number | null = null;
  let runBreaks = false;
  let runHasChapter = false;
  for (const [i, b] of blocks.entries()) {
    if (isHeading(b)) {
      if (b.level === 1) chapter = b.seq;
      runStart ??= i;
      const isSection =
        sectionsBreak && chapter >= 0 && (b.level ?? 3) <= sectionLevel.get(chapter)!;
      runBreaks ||= b.level === 1 || isSection;
      runHasChapter ||= b.level === 1;
      continue;
    }
    if (runStart !== null && runStart > 0 && runBreaks && (runHasChapter || b.kind !== "entry")) {
      breaks.add(blocks[runStart]!.seq);
    }
    runStart = null;
    runBreaks = false;
    runHasChapter = false;
  }
  return breaks;
}

/** Words read up to a position (the part of the block before `offset` is prorated). */
export function wordsAt(index: DocumentIndex, blocks: BlockMeta[], position: TextPosition) {
  const before = index.wordsBefore[position.seq] ?? index.totalWords;
  const block = blocks[position.seq];
  if (!block || block.chars === 0) return before;
  const inBlock = (index.wordsBefore[position.seq + 1] ?? before) - before;
  return before + inBlock * Math.min(1, position.offset / block.chars);
}

/** The innermost heading at or before `seq`. */
export function sectionAt(index: DocumentIndex, seq: number): OutlineEntry | null {
  let found: OutlineEntry | null = null;
  for (const entry of index.outline) {
    if (entry.seq > seq) break;
    found = entry;
  }
  return found;
}

/** Breadcrumb: the chain of headings containing `seq`, outermost first. */
export function trail(index: DocumentIndex, seq: number): OutlineEntry[] {
  const chain: OutlineEntry[] = [];
  for (const entry of index.outline) {
    if (entry.seq > seq) break;
    while (chain.length > 0 && chain[chain.length - 1]!.level >= entry.level) chain.pop();
    chain.push(entry);
  }
  return chain;
}

/** Word range of the section that holds `seq`: from its heading to its last block. */
export function sectionSpan(index: DocumentIndex, seq: number) {
  const section = sectionAt(index, seq);
  if (!section) {
    // Front matter before the first heading.
    const first = index.outline[0];
    return { start: 0, end: first ? index.wordsBefore[first.seq]! : index.totalWords, section };
  }
  return {
    start: index.wordsBefore[section.seq]!,
    end: index.wordsBefore[section.endSeq + 1]!,
    section,
  };
}

export function minutesFor(words: number, wordsPerMinute: number) {
  return Math.max(0, words) / Math.max(60, wordsPerMinute);
}

/** "6 min", "under a minute", "1 h 20 min". */
export function shortMinutes(minutes: number) {
  if (minutes < 1) return "under a minute";
  const m = Math.ceil(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
