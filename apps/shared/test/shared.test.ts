import { describe, expect, test } from "bun:test";
import {
  addDays,
  calendarDays,
  countWords,
  documentTitle,
  localHour,
  mondayOf,
  readingState,
  searchBlocks,
  streaks,
  weeklyTotals,
  wordsPerMinuteFrom,
} from "../src/index.ts";

const day = (date: string, seconds: number) => ({ date, seconds, pagesRead: 1, sessions: 1 });

describe("text", () => {
  test("countWords and documentTitle", () => {
    expect(countWords("  a b\n c ")).toBe(3);
    expect(countWords("   ")).toBe(0);
    expect(documentTitle("deep_work-notes.pdf")).toBe("deep work notes");
  });

  test("searchBlocks finds every match with context, up to the limit", () => {
    const blocks = [
      { seq: 0, text: "Foo bar foo", pageStart: 1 },
      { seq: 1, text: "no match", pageStart: 2 },
      { seq: 2, text: "FOO", pageStart: 3 },
    ];
    const { results, truncated } = searchBlocks(blocks, "foo", 10);
    expect(results.map((r) => [r.seq, r.offset, r.match])).toEqual([
      [0, 0, "Foo"],
      [0, 8, "foo"],
      [2, 0, "FOO"],
    ]);
    expect(truncated).toBe(false);
    expect(searchBlocks(blocks, "foo", 2).truncated).toBe(true);
  });
});

describe("reading", () => {
  test("wpm falls back to the default with little reading, and is clamped", () => {
    expect(wordsPerMinuteFrom({ words: 100, seconds: 60 })).toBe(230);
    expect(wordsPerMinuteFrom({ words: 100_000, seconds: 600 })).toBe(600);
    expect(wordsPerMinuteFrom({ words: 3000, seconds: 900 })).toBe(200);
  });

  test("readingState", () => {
    expect(
      readingState({
        blockCount: 4,
        wordCount: 100,
        wordsBefore: 0,
        currentBlock: null,
        position: null,
      }),
    ).toEqual({ progress: 0, wordsLeft: 100, finished: false });
    const s = readingState({
      blockCount: 4,
      wordCount: 100,
      wordsBefore: 50,
      currentBlock: "a b c d",
      position: { seq: 1, offset: 4 },
    });
    expect(s.progress).toBe(0.5);
    expect(s.wordsLeft).toBe(48);
  });
});

describe("stats", () => {
  test("dates", () => {
    expect(mondayOf("2026-12-20")).toBe("2026-12-14");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(localHour("UTC", new Date("2026-01-01T23:30:00Z"))).toBe(23);
    expect(localHour("Asia/Kolkata", new Date("2026-01-01T23:30:00Z"))).toBe(5);
  });

  test("streaks count back from today or yesterday", () => {
    const days = [
      day("2026-12-15", 600),
      day("2026-12-16", 600),
      day("2026-12-18", 600),
      day("2026-12-19", 600),
    ];
    expect(streaks(days, "2026-12-20")).toEqual({ current: 2, best: 2, readToday: false });
    expect(streaks([...days, day("2026-12-20", 30)], "2026-12-20").current).toBe(2);
  });

  test("calendar and weekly totals", () => {
    const days = [day("2026-12-19", 120)];
    expect(calendarDays(days, "2026-12-20", 3)).toEqual([
      { date: "2026-12-18", minutes: 0 },
      { date: "2026-12-19", minutes: 2 },
      { date: "2026-12-20", minutes: 0 },
    ]);
    expect(weeklyTotals(days, "2026-12-14", 1)).toEqual([
      { weekStart: "2026-12-14", minutes: 2, pagesRead: 1, sessions: 1 },
    ]);
  });
});
