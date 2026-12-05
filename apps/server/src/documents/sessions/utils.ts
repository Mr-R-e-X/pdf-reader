import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "#db/client";
import { readingSessions } from "./schema.ts";

const DEFAULT_WPM = 230;
const MIN_WPM = 120;
const MAX_WPM = 600;
/** Sessions shorter than this are mostly skimming or jumping around. */
const MIN_SESSION_SECONDS = 120;
/** Below this much reading in the window, fall back to the default. */
const MIN_SAMPLE_SECONDS = 600;

/** The user's reading speed over the last 30 days, in words per minute. */
export async function personalWordsPerMinute(userId: string): Promise<number> {
  const [row] = await db
    .select({
      words: sql<number>`coalesce(sum(${readingSessions.wordsRead}), 0)`.mapWith(Number),
      seconds: sql<number>`coalesce(sum(${readingSessions.activeSeconds}), 0)`.mapWith(Number),
    })
    .from(readingSessions)
    .where(
      and(
        eq(readingSessions.userId, userId),
        gte(readingSessions.startedAt, sql`now() - interval '30 days'`),
        gte(readingSessions.activeSeconds, MIN_SESSION_SECONDS),
      ),
    );
  if (!row || row.seconds < MIN_SAMPLE_SECONDS) return DEFAULT_WPM;
  const wpm = Math.round(row.words / (row.seconds / 60));
  return Math.min(MAX_WPM, Math.max(MIN_WPM, wpm));
}

/** Whole minutes to read `words` at `wpm`, rounded up (0 only when nothing is left). */
export function minutesFor(words: number, wpm: number): number {
  return words > 0 ? Math.ceil(words / wpm) : 0;
}
