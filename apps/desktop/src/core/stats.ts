import {
  addDays,
  calendarDays,
  daysAfterMonday,
  documentTitle,
  localDate,
  minutesFor,
  mondayOf,
  streaks,
  sum,
  toMinutes,
  weeklyTotals,
  type DayTotal,
} from "@pdf-reader/shared";
import { all, type Db } from "./db.ts";
import {
  libraryRows,
  personalWordsPerMinute,
  wordsLeftInSection,
  type LibraryRow,
} from "./library.ts";

const CALENDAR_DAYS = 35;

type SessionRow = {
  documentId: string | null;
  startedAt: string;
  activeSeconds: number;
  pagesRead: number;
};

/** Local-day and local-hour of timestamps in one zone (one formatter, reused). */
function zoneClock(tz: string) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    hourCycle: "h23",
  });
  return {
    date: (iso: string) => day.format(new Date(iso)),
    hour: (iso: string) => Number(hour.format(new Date(iso))) % 24,
  };
}

function sessions(db: Db): SessionRow[] {
  return all<SessionRow>(
    db,
    `SELECT document_id AS documentId, started_at AS startedAt,
            active_seconds AS activeSeconds, pages_read AS pagesRead
     FROM reading_sessions ORDER BY started_at`,
  );
}

/** Reading per local day (by session start), oldest first, over all time. */
function dailyTotals(rows: SessionRow[], dateOf: (iso: string) => string): DayTotal[] {
  const byDate = new Map<string, DayTotal>();
  for (const row of rows) {
    const date = dateOf(row.startedAt);
    const day = byDate.get(date) ?? { date, seconds: 0, pagesRead: 0, sessions: 0 };
    day.seconds += row.activeSeconds;
    day.pagesRead += row.pagesRead;
    day.sessions += 1;
    byDate.set(date, day);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** `GET /api/stats/summary`, as the server answers it. */
export function statsSummary(db: Db, tz: string) {
  const clock = zoneClock(tz);
  const today = localDate(tz);
  const weekStart = mondayOf(today);
  const days = dailyTotals(sessions(db), clock.date);
  const library = libraryRows(db);
  const wpm = personalWordsPerMinute(db);
  const weekHighlights = all<{ createdAt: string }>(
    db,
    "SELECT created_at AS createdAt FROM highlights",
  ).filter((h) => clock.date(h.createdAt) >= weekStart).length;

  const week = days.filter((d) => d.date >= weekStart);
  const calendar = calendarDays(days, today, CALENDAR_DAYS);
  const completed = library.filter((row) => row.status === "completed");

  return {
    streak: streaks(days, today),
    week: {
      minutes: toMinutes(sum(week, (d) => d.seconds)),
      pagesRead: sum(week, (d) => d.pagesRead),
      highlights: weekHighlights,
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
    continue: continueReading(db, completed, wpm),
    wordsPerMinute: wpm,
  };
}

/** `GET /api/stats/detail`, as the server answers it. */
export function statsDetail(db: Db, tz: string, weeks: number) {
  const clock = zoneClock(tz);
  const today = localDate(tz);
  // Whole weeks, Monday to Sunday, ending with the current one.
  const from = addDays(mondayOf(today), -7 * (weeks - 1));
  const rows = sessions(db);
  const days = dailyTotals(rows, clock.date);
  const wpm = personalWordsPerMinute(db);
  const inRange = rows.filter((row) => clock.date(row.startedAt) >= from);

  const secondsByHour = new Map<number, number>();
  const secondsByDocument = new Map<string, number>();
  for (const row of inRange) {
    const hour = clock.hour(row.startedAt);
    secondsByHour.set(hour, (secondsByHour.get(hour) ?? 0) + row.activeSeconds);
    if (row.documentId) {
      secondsByDocument.set(
        row.documentId,
        (secondsByDocument.get(row.documentId) ?? 0) + row.activeSeconds,
      );
    }
  }
  const filenames = new Map(
    all<{ id: string; filename: string }>(db, "SELECT id, filename FROM documents").map((d) => [
      d.id,
      d.filename,
    ]),
  );
  const topDocuments = [...secondsByDocument]
    .filter(([id]) => filenames.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([documentId, seconds]) => ({
      documentId,
      title: documentTitle(filenames.get(documentId)!),
      minutes: toMinutes(seconds),
    }));

  const counted = inRange.filter((row) => row.activeSeconds >= 1);
  const sessionCount = counted.length;
  const sessionSeconds = sum(counted, (row) => row.activeSeconds);
  const weekly = weeklyTotals(days, from, weeks);

  return {
    from,
    to: today,
    daily: calendarDays(days, today, 7 * (weeks - 1) + daysAfterMonday(today) + 1),
    weekly,
    topDocuments,
    timeOfDay: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      minutes: toMinutes(secondsByHour.get(hour) ?? 0),
    })),
    streak: streaks(days, today),
    totals: {
      minutes: toMinutes(sessionSeconds),
      sessions: sessionCount,
      pagesRead: sum(weekly, (w) => w.pagesRead),
    },
    averageSessionMinutes: sessionCount ? Math.round(sessionSeconds / sessionCount / 6) / 10 : 0,
    wordsPerMinute: wpm,
  };
}

/**
 * The document read most recently that isn't finished, with where the reader
 * is and how long the rest (and the rest of the current section) takes.
 */
function continueReading(db: Db, rows: LibraryRow[], wpm: number) {
  const row = rows
    .filter((r) => r.lastReadAt && !r.finished)
    .sort((a, b) => b.lastReadAt!.localeCompare(a.lastReadAt!))[0];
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
    minutesLeftInSection: minutesFor(wordsLeftInSection(db, row.id), wpm),
  };
}
