/** Dates are local calendar days as `YYYY-MM-DD`. */

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The date (`YYYY-MM-DD`) of `at` in the zone (default: now). */
export function localDate(tz: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Local hour (0–23) of `at` in the zone. */
export function localHour(tz: string, at: Date): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    hourCycle: "h23",
  }).format(at);
  return Number(hour) % 24;
}

export function mondayOf(date: string): string {
  return addDays(date, -daysAfterMonday(date));
}

export function daysAfterMonday(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type DayTotal = { date: string; seconds: number; pagesRead: number; sessions: number };

/** The last `count` days up to and including `today`, oldest first, with minutes read. */
export function calendarDays(days: DayTotal[], today: string, count: number) {
  const seconds = new Map(days.map((d) => [d.date, d.seconds]));
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i - count + 1);
    return { date, minutes: toMinutes(seconds.get(date) ?? 0) };
  });
}

/** A day counts toward a streak once it has this much reading. */
export const STREAK_DAY_SECONDS = 60;

/**
 * Consecutive reading days. The current streak counts back from today, or
 * from yesterday when nothing has been read yet today (it isn't broken yet).
 * `days` must be oldest first.
 */
export function streaks(days: DayTotal[], today: string) {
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

/** Whole weeks (Monday–Sunday) ending with today's, with totals per week. */
export function weeklyTotals(days: DayTotal[], from: string, weeks: number) {
  const totalsByDate = new Map(days.map((d) => [d.date, d]));
  return Array.from({ length: weeks }, (_, i) => {
    const weekStart = addDays(from, 7 * i);
    const weekDays = Array.from({ length: 7 }, (_, j) => totalsByDate.get(addDays(weekStart, j)));
    return {
      weekStart,
      minutes: toMinutes(sum(weekDays, (d) => d?.seconds ?? 0)),
      pagesRead: sum(weekDays, (d) => d?.pagesRead ?? 0),
      sessions: sum(weekDays, (d) => d?.sessions ?? 0),
    };
  });
}

export function sum<T>(items: T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

export function toMinutes(seconds: number): number {
  return Math.round(seconds / 60);
}
