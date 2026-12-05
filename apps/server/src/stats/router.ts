import { zValidator } from "@hono/zod-validator";
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import {
  documentBlocks,
  documents,
  highlights,
  readingProgress,
  readingSessions,
} from "#db/schema";
import { requireAuth, type AuthEnv } from "../auth/middleware.ts";
import { minutesFor, personalWordsPerMinute } from "../documents/sessions/utils.ts";
import { documentTitle, libraryRows, wordCountSql, type LibraryRow } from "../documents/utils.ts";
import { postgresTimeZone } from "./time-zone.ts";

const CALENDAR_DAYS = 35;

/** Mounted at `/api/stats`. Every route takes `?tz=` (IANA zone) to bucket days locally. */
export const statsRouter = new Hono<AuthEnv>()
  .use(requireAuth)
  .get(
    "/summary",
    zValidator("query", z.object({ tz: timeZoneSchema() })),
    async function getSummary(c) {
      const tz = await postgresTimeZone(c.req.valid("query").tz);
      if (!tz) return c.json({ error: "Unknown time zone" }, 400);
      const userId = c.var.user.id;
      const today = localDate(tz);
      const weekStart = mondayOf(today);

      const [days, library, wpm, [weekHighlights]] = await Promise.all([
        dailyTotals(userId, tz),
        libraryRows(userId),
        personalWordsPerMinute(userId),
        db
          .select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(highlights)
          .where(
            and(
              eq(highlights.userId, userId),
              sql`(${highlights.createdAt} at time zone ${tz})::date >= ${weekStart}::date`,
            ),
          ),
      ]);

      const week = days.filter((d) => d.date >= weekStart);
      const calendar = calendarDays(days, today, CALENDAR_DAYS);
      const completed = library.filter((row) => row.status === "completed");

      return c.json({
        streak: streaks(days, today),
        week: {
          minutes: toMinutes(sum(week, (d) => d.seconds)),
          pagesRead: sum(week, (d) => d.pagesRead),
          highlights: weekHighlights?.count ?? 0,
          sessions: sum(week, (d) => d.sessions),
        },
        calendar: {
          days: calendar,
          averageMinutes: Math.round(sum(calendar, (d) => d.minutes) / CALENDAR_DAYS),
        },
        library: {
          documents: completed.length,
          finished: completed.filter((row) => row.finished).length,
          highlights: sum(library, (row) => row.highlightCount),
        },
        continue: await continueReading(completed, userId, wpm),
        wordsPerMinute: wpm,
      });
    },
  )
  .get("/reading-rate", async function getReadingRate(c) {
    return c.json({ wordsPerMinute: await personalWordsPerMinute(c.var.user.id) });
  })
  .get(
    "/detail",
    zValidator(
      "query",
      z.object({
        tz: timeZoneSchema(),
        weeks: z.coerce.number().int().min(1).max(104).default(26),
      }),
    ),
    async function getDetail(c) {
      const { weeks } = c.req.valid("query");
      const tz = await postgresTimeZone(c.req.valid("query").tz);
      if (!tz) return c.json({ error: "Unknown time zone" }, 400);
      const userId = c.var.user.id;
      const today = localDate(tz);
      // Whole weeks, Monday to Sunday, ending with the current one.
      const from = addDays(mondayOf(today), -7 * (weeks - 1));
      const inRange = and(
        eq(readingSessions.userId, userId),
        sql`(${readingSessions.startedAt} at time zone ${tz})::date >= ${from}::date`,
      );

      const [days, wpm, hours, topDocuments, [sessions]] = await Promise.all([
        dailyTotals(userId, tz),
        personalWordsPerMinute(userId),
        db
          .select({
            hour: sql<number>`extract(hour from ${readingSessions.startedAt} at time zone ${tz})::int`,
            seconds: sql<number>`sum(${readingSessions.activeSeconds})`.mapWith(Number),
          })
          .from(readingSessions)
          .where(inRange)
          .groupBy(sql`1`),
        db
          .select({
            documentId: readingSessions.documentId,
            filename: documents.filename,
            seconds: sql<number>`sum(${readingSessions.activeSeconds})`.mapWith(Number),
          })
          .from(readingSessions)
          .innerJoin(documents, eq(documents.id, readingSessions.documentId))
          .where(and(inRange, isNotNull(readingSessions.documentId)))
          .groupBy(readingSessions.documentId, documents.filename)
          .orderBy(desc(sql`3`))
          .limit(10),
        db
          .select({
            count: sql<number>`count(*)`.mapWith(Number),
            seconds: sql<number>`coalesce(sum(${readingSessions.activeSeconds}), 0)`.mapWith(
              Number,
            ),
          })
          .from(readingSessions)
          .where(and(inRange, gte(readingSessions.activeSeconds, 1))),
      ]);

      const daily = calendarDays(days, today, 7 * (weeks - 1) + daysAfterMonday(today) + 1);
      const totalsByDate = new Map(days.map((d) => [d.date, d]));
      const weekly = Array.from({ length: weeks }, (_, i) => {
        const weekStart = addDays(from, 7 * i);
        const weekDays = Array.from({ length: 7 }, (_, j) =>
          totalsByDate.get(addDays(weekStart, j)),
        );
        return {
          weekStart,
          minutes: toMinutes(sum(weekDays, (d) => d?.seconds ?? 0)),
          pagesRead: sum(weekDays, (d) => d?.pagesRead ?? 0),
          sessions: sum(weekDays, (d) => d?.sessions ?? 0),
        };
      });
      const secondsByHour = new Map(hours.map((h) => [h.hour, h.seconds]));

      return c.json({
        from,
        to: today,
        daily,
        weekly,
        topDocuments: topDocuments.map((d) => ({
          documentId: d.documentId!,
          title: documentTitle(d.filename),
          minutes: toMinutes(d.seconds),
        })),
        timeOfDay: Array.from({ length: 24 }, (_, hour) => ({
          hour,
          minutes: toMinutes(secondsByHour.get(hour) ?? 0),
        })),
        streak: streaks(days, today),
        totals: {
          minutes: toMinutes(sessions?.seconds ?? 0),
          sessions: sessions?.count ?? 0,
          pagesRead: sum(weekly, (w) => w.pagesRead),
        },
        averageSessionMinutes: sessions?.count
          ? Math.round(sessions.seconds / sessions.count / 6) / 10
          : 0,
        wordsPerMinute: wpm,
      });
    },
  );

/** `?tz=`: an IANA time zone that both `Intl` and Postgres understand. Defaults to UTC. */
function timeZoneSchema() {
  return z.string().max(64).default("UTC").refine(isTimeZone, { message: "Unknown time zone" });
}

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Today's date (`YYYY-MM-DD`) in the zone. */
function localDate(tz: string, at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

function mondayOf(date: string): string {
  return addDays(date, -daysAfterMonday(date));
}

function daysAfterMonday(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type DayTotal = { date: string; seconds: number; pagesRead: number; sessions: number };

/** Reading per local day (by session start), oldest first, over all time. */
async function dailyTotals(userId: string, tz: string): Promise<DayTotal[]> {
  return db
    .select({
      date: sql<string>`to_char((${readingSessions.startedAt} at time zone ${tz})::date, 'YYYY-MM-DD')`,
      seconds: sql<number>`sum(${readingSessions.activeSeconds})`.mapWith(Number),
      pagesRead: sql<number>`sum(${readingSessions.pagesRead})`.mapWith(Number),
      sessions: sql<number>`count(*)`.mapWith(Number),
    })
    .from(readingSessions)
    .where(eq(readingSessions.userId, userId))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
}

/** The last `count` days up to and including `today`, oldest first, with minutes read. */
function calendarDays(days: DayTotal[], today: string, count: number) {
  const seconds = new Map(days.map((d) => [d.date, d.seconds]));
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i - count + 1);
    return { date, minutes: toMinutes(seconds.get(date) ?? 0) };
  });
}

/** A day counts toward a streak once it has this much reading. */
const STREAK_DAY_SECONDS = 60;

/**
 * Consecutive reading days. The current streak counts back from today, or
 * from yesterday when nothing has been read yet today (it isn't broken yet).
 */
function streaks(days: DayTotal[], today: string) {
  const read = days.filter((d) => d.seconds >= STREAK_DAY_SECONDS).map((d) => d.date);
  const readDays = new Set(read);
  const readToday = readDays.has(today);

  let current = 0;
  for (
    let day = readToday ? today : addDays(today, -1);
    readDays.has(day);
    day = addDays(day, -1)
  ) {
    current++;
  }

  let best = 0;
  let run = 0;
  read.forEach((date, i) => {
    run = i > 0 && addDays(read[i - 1]!, 1) === date ? run + 1 : 1;
    best = Math.max(best, run);
  });

  return { current, best, readToday };
}

/**
 * The document read most recently that isn't finished, with where the reader
 * is and how long the rest (and the rest of the current section) takes.
 */
async function continueReading(rows: LibraryRow[], userId: string, wpm: number) {
  const row = rows
    .filter((r) => r.lastReadAt && !r.finished)
    .sort((a, b) => b.lastReadAt!.getTime() - a.lastReadAt!.getTime())[0];
  if (!row) return null;

  return {
    documentId: row.id,
    title: row.title,
    page: row.page,
    pageCount: row.pageCount,
    progress: row.progress,
    hasThumbnail: row.hasThumbnail,
    coverColor: row.coverColor,
    section: row.section,
    wordsLeft: row.wordsLeft,
    minutesLeft: minutesFor(row.wordsLeft, wpm),
    minutesLeftInSection: minutesFor(await wordsLeftInSection(row.id, userId), wpm),
  };
}

/** Words from the reading position up to the next heading (or the end). */
async function wordsLeftInSection(documentId: string, userId: string): Promise<number> {
  const [row] = await db
    .select({
      words: sql<number>`coalesce(sum(
        case when ${documentBlocks.seq} = ${readingProgress.seq}
          then round(${wordCountSql(documentBlocks.text)}
            * (1 - least(1, ${readingProgress.offset}::float / greatest(length(${documentBlocks.text}), 1))))
          else ${wordCountSql(documentBlocks.text)} end), 0)`.mapWith(Number),
    })
    .from(readingProgress)
    .innerJoin(
      documentBlocks,
      and(
        eq(documentBlocks.documentId, readingProgress.documentId),
        gte(documentBlocks.seq, readingProgress.seq),
      ),
    )
    .where(
      and(
        eq(readingProgress.documentId, documentId),
        eq(readingProgress.userId, userId),
        sql`${documentBlocks.seq} < coalesce((
          select min(next.seq) from ${documentBlocks} next
          where next.document_id = ${readingProgress.documentId}
            and next.kind = 'heading' and next.seq > ${readingProgress.seq}), 2147483647)`,
      ),
    );
  return row?.words ?? 0;
}

function sum<T>(items: T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

function toMinutes(seconds: number): number {
  return Math.round(seconds / 60);
}
