import { countWords } from "./text.ts";

export const DEFAULT_WPM = 230;
export const MIN_WPM = 120;
export const MAX_WPM = 600;
/** Sessions shorter than this are mostly skimming or jumping around. */
export const MIN_WPM_SESSION_SECONDS = 120;
/** Below this much reading in the window, fall back to the default. */
export const MIN_WPM_SAMPLE_SECONDS = 600;
/** How far back reading speed is measured. */
export const WPM_WINDOW_DAYS = 30;

/**
 * Reading speed from the totals of qualifying sessions (recent, at least
 * `MIN_WPM_SESSION_SECONDS` long), clamped; the default when there's too little.
 */
export function wordsPerMinuteFrom(totals: { words: number; seconds: number }): number {
  if (totals.seconds < MIN_WPM_SAMPLE_SECONDS) return DEFAULT_WPM;
  const wpm = Math.round(totals.words / (totals.seconds / 60));
  return Math.min(MAX_WPM, Math.max(MIN_WPM, wpm));
}

/** Whole minutes to read `words` at `wpm`, rounded up (0 only when nothing is left). */
export function minutesFor(words: number, wpm: number): number {
  return words > 0 ? Math.ceil(words / wpm) : 0;
}

/** Share of the words a document still has left at which it counts as finished. */
export const FINISHED_WORDS_LEFT = 0.02;

/**
 * Where a reader stands in a document, from its block totals and the
 * reading position (null when never opened).
 */
export function readingState(input: {
  blockCount: number;
  wordCount: number;
  /** Words in whole blocks before the position. */
  wordsBefore: number;
  /** Text of the block at the position. */
  currentBlock: string | null;
  position: { seq: number; offset: number } | null;
}) {
  const { blockCount, wordCount, wordsBefore, currentBlock, position } = input;
  const started = position !== null;
  // Words read so far: whole blocks before the position, plus the share of
  // the current block up to the character offset.
  const currentWords = currentBlock ? countWords(currentBlock) : 0;
  const share = currentBlock ? Math.min(1, (position?.offset ?? 0) / currentBlock.length) : 0;
  const wordsRead = started ? wordsBefore + Math.round(currentWords * share) : 0;
  const wordsLeft = Math.max(0, wordCount - wordsRead);
  const progress = started && blockCount ? Math.min(1, (position.seq + 1) / blockCount) : 0;
  return {
    progress,
    wordsLeft,
    finished:
      started &&
      blockCount > 0 &&
      (progress === 1 || wordsLeft <= Math.floor(wordCount * FINISHED_WORDS_LEFT)),
  };
}
