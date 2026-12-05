// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { forgetAllowed, request, testUsers } from "../lib/test-auth.ts";

const [alice, bob] = testUsers("alice", "bob");

const { db } = await import("#db/client");
const {
  documentBlocks,
  documents,
  documentUploads,
  highlights,
  readingProgress,
  readingSessions,
  user,
} = await import("#db/schema");
const { inArray } = await import("drizzle-orm");

const TZ = "Asia/Kolkata";
const docId = crypto.randomUUID();
const BLOCKS = [
  { kind: "heading" as const, level: 1 as const, text: "Chapter One" },
  { kind: "paragraph" as const, text: "one two three four five six seven eight nine ten" },
  { kind: "heading" as const, level: 2 as const, text: "Part Two" },
  { kind: "paragraph" as const, text: "one two three four five six seven eight" },
  { kind: "paragraph" as const, text: "one two three four five six" },
  { kind: "heading" as const, level: 2 as const, text: "Part Three" },
  { kind: "paragraph" as const, text: "one two three four" },
];

const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const day = (offset: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
/** An instant at a local Kolkata wall-clock time on `date`. */
const local = (date: string, time: string) => new Date(`${date}T${time}+05:30`);

// Reading days in Kolkata: today (just after midnight), yesterday (just
// before midnight), and the day before. In UTC the first two are the same
// day, so the streak only holds when days are bucketed locally.
// Older: a 4-day run, and a day with too little reading to count.
const SESSIONS = [
  { startedAt: local(today, "00:00:30"), activeSeconds: 120 },
  { startedAt: local(day(-1), "23:58:00"), activeSeconds: 120 },
  { startedAt: local(day(-2), "12:00:00"), activeSeconds: 120 },
  { startedAt: local(day(-4), "09:00:00"), activeSeconds: 30 },
  ...[-10, -9, -8, -7].map((d) => ({
    startedAt: local(day(d), "21:00:00"),
    activeSeconds: 120,
  })),
].map((s, i) => ({
  ...s,
  id: crypto.randomUUID(),
  userId: alice.id,
  documentId: docId,
  lastActiveAt: new Date(s.startedAt.getTime() + s.activeSeconds * 1000),
  startSeq: 0,
  endSeq: 3,
  pagesRead: i + 1,
  // 300 words per minute.
  wordsRead: s.activeSeconds * 5,
}));

function stats(path: string, as = alice) {
  return request(`/api/stats${path}`, as);
}

beforeAll(async () => {
  await db.insert(user).values([alice, bob]);
  await db
    .insert(documentUploads)
    .values({ id: docId, userId: alice.id, filename: "deep_work.pdf" });
  await db
    .insert(documents)
    .values({ id: docId, userId: alice.id, filename: "deep_work.pdf", pageCount: 7 });
  await db.insert(documentBlocks).values(
    BLOCKS.map((b, seq) => ({
      ...b,
      seq,
      level: "level" in b ? b.level : null,
      documentId: docId,
      pageStart: seq + 1,
      pageEnd: seq + 1,
    })),
  );
  await db.insert(readingProgress).values({ userId: alice.id, documentId: docId, seq: 3 });
  await db.insert(readingSessions).values(SESSIONS);
  await db.insert(highlights).values({
    userId: alice.id,
    documentId: docId,
    startSeq: 1,
    startOffset: 0,
    endSeq: 1,
    endOffset: 3,
    quote: "one",
    color: "yellow",
  });
});

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [alice.id, bob.id]));
  await forgetAllowed([alice, bob]);
});

type Summary = {
  streak: { current: number; best: number; readToday: boolean };
  week: { minutes: number; pagesRead: number; highlights: number; sessions: number };
  calendar: { days: Array<{ date: string; minutes: number }>; averageMinutes: number };
  library: { documents: number; finished: number; highlights: number };
  continue: Record<string, unknown> | null;
  wordsPerMinute: number;
};

describe("stats API", () => {
  test("requires sign-in and a known time zone", async () => {
    expect((await request(`/api/stats/summary?tz=${TZ}`, null)).status).toBe(401);
    expect((await stats("/summary?tz=Mars/Olympus_Mons")).status).toBe(400);
    expect((await stats("/detail?tz=nope")).status).toBe(400);
    expect((await stats(`/detail?tz=${TZ}&weeks=0`)).status).toBe(400);
  });

  test("legacy zone aliases browsers send (Asia/Calcutta) work like the IANA name", async () => {
    const legacy = await stats("/summary?tz=Asia/Calcutta");
    expect(legacy.status).toBe(200);
    const current = (await (await stats(`/summary?tz=${TZ}`)).json()) as Summary;
    expect(((await legacy.json()) as Summary).calendar).toEqual(current.calendar);
    expect((await stats("/detail?tz=Asia/Calcutta")).status).toBe(200);
  });

  test("streak counts local days across midnight", async () => {
    const summary = (await (await stats(`/summary?tz=${TZ}`)).json()) as Summary;
    expect(summary.streak).toEqual({ current: 3, best: 4, readToday: true });
  });

  test("35-day calendar ends today, and the week starts on Monday", async () => {
    const summary = (await (await stats(`/summary?tz=${TZ}`)).json()) as Summary;
    const { days } = summary.calendar;
    expect(days).toHaveLength(35);
    expect(days[0]!.date).toBe(day(-34));
    expect(days[34]).toEqual({ date: today, minutes: 2 });
    expect(days.find((d) => d.date === day(-4))!.minutes).toBe(1);
    // 7 sessions of 2 minutes and one of 30s (rounded to 1 minute that day).
    expect(summary.calendar.averageMinutes).toBe(Math.round(15 / 35));

    const monday = day(-((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const thisWeek = SESSIONS.filter(
      (s) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(s.startedAt) >= monday,
    );
    expect(summary.week).toEqual({
      minutes: Math.round(thisWeek.reduce((t, s) => t + s.activeSeconds, 0) / 60),
      pagesRead: thisWeek.reduce((t, s) => t + s.pagesRead, 0),
      highlights: 1,
      sessions: thisWeek.length,
    });
  });

  test("continue reading: position, section and time left at the personal pace", async () => {
    const summary = (await (await stats(`/summary?tz=${TZ}`)).json()) as Summary;
    expect(summary.wordsPerMinute).toBe(300);
    expect(summary.library).toEqual({ documents: 1, finished: 0, highlights: 1 });
    expect(summary.continue).toEqual({
      documentId: docId,
      title: "deep work",
      page: 4,
      pageCount: 7,
      progress: 4 / 7,
      hasThumbnail: false,
      coverColor: null,
      section: { seq: 2, text: "Part Two", level: 2 },
      // 8 + 6 in "Part Two", then the 2-word heading and 4 more.
      wordsLeft: 20,
      minutesLeft: 1,
      minutesLeftInSection: 1,
    });

    const rate = (await (await stats("/reading-rate")).json()) as { wordsPerMinute: number };
    expect(rate.wordsPerMinute).toBe(300);
  });

  test("a user with no reading gets empty stats", async () => {
    const summary = (await (await stats(`/summary?tz=${TZ}`, bob)).json()) as Summary;
    expect(summary.streak).toEqual({ current: 0, best: 0, readToday: false });
    expect(summary.continue).toBeNull();
    expect(summary.wordsPerMinute).toBe(230);
    expect(summary.calendar.days.every((d) => d.minutes === 0)).toBe(true);
  });

  test("detail: daily and weekly series, top documents, time of day", async () => {
    const res = await stats(`/detail?tz=${TZ}&weeks=4`);
    expect(res.status).toBe(200);
    const detail = (await res.json()) as {
      from: string;
      to: string;
      daily: Array<{ date: string; minutes: number }>;
      weekly: Array<{ weekStart: string; minutes: number }>;
      topDocuments: Array<{ documentId: string; title: string; minutes: number }>;
      timeOfDay: Array<{ hour: number; minutes: number }>;
      streak: { best: number };
      totals: { minutes: number; sessions: number; pagesRead: number };
      averageSessionMinutes: number;
    };
    expect(detail.to).toBe(today);
    expect(detail.daily[0]!.date).toBe(detail.from);
    expect(detail.daily.at(-1)!.date).toBe(today);
    expect(detail.weekly).toHaveLength(4);
    expect(detail.weekly[0]!.weekStart).toBe(detail.from);
    expect(detail.topDocuments).toEqual([{ documentId: docId, title: "deep work", minutes: 15 }]);
    expect(detail.timeOfDay).toHaveLength(24);
    expect(detail.timeOfDay[21]!.minutes).toBe(8);
    expect(detail.streak.best).toBe(4);
    expect(detail.totals).toEqual({ minutes: 15, sessions: 8, pagesRead: 36 });
    expect(detail.averageSessionMinutes).toBe(1.8);
  });
});
