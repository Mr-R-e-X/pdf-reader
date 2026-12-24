import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "#db/client";
import { MIN_WPM_SESSION_SECONDS, wordsPerMinuteFrom } from "@pdf-reader/shared";
import { readingSessions } from "./schema.ts";

export { minutesFor } from "@pdf-reader/shared";

/** The user's reading speed over the last 30 days (`WPM_WINDOW_DAYS`), in words per minute. */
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
        gte(readingSessions.activeSeconds, MIN_WPM_SESSION_SECONDS),
      ),
    );
  return wordsPerMinuteFrom(row ?? { words: 0, seconds: 0 });
}
