import type { ReadingBlock, TextPosition } from "@/lib/api";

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

export function buildIndex(blocks: ReadingBlock[]): DocumentIndex {
  const wordsBefore = [0];
  for (const block of blocks) {
    wordsBefore.push(wordsBefore[wordsBefore.length - 1]! + blockWords(block));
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
      text: h.text.trim(),
      pageStart: h.pageStart,
      endSeq,
      words: wordsBefore[wordsEnd]! - wordsBefore[h.seq]!,
    };
  });

  return { outline, wordsBefore, totalWords };
}

export function blockWords(block: ReadingBlock) {
  if (block.kind === "figure") return 0;
  const text = block.text.trim();
  return text ? text.split(/\s+/).length : 0;
}

/** Words read up to a position (the part of the block before `offset` is prorated). */
export function wordsAt(index: DocumentIndex, blocks: ReadingBlock[], position: TextPosition) {
  const before = index.wordsBefore[position.seq] ?? index.totalWords;
  const block = blocks[position.seq];
  if (!block || block.text.length === 0) return before;
  const inBlock = (index.wordsBefore[position.seq + 1] ?? before) - before;
  return before + inBlock * Math.min(1, position.offset / block.text.length);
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
