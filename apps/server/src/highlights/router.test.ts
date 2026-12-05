// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { forgetAllowed, request, testUsers } from "../lib/test-auth.ts";

const [alice, bob] = testUsers("alice", "bob");

const { db } = await import("#db/client");
const { documentBlocks, documents, documentUploads, highlights, user } = await import("#db/schema");
const { inArray } = await import("drizzle-orm");

const bookId = crypto.randomUUID();
const notesId = crypto.randomUUID();

const highlight = (documentId: string, startSeq: number, quote: string, minutesAgo: number) => ({
  userId: alice.id,
  documentId,
  startSeq,
  startOffset: 0,
  endSeq: startSeq,
  endOffset: quote.length,
  quote,
  color: "yellow" as const,
  createdAt: new Date(Date.now() - minutesAgo * 60_000),
});

beforeAll(async () => {
  await db.insert(user).values([alice, bob]);
  const docs = [
    { id: bookId, userId: alice.id, filename: "The_Book-v2.PDF" },
    { id: notesId, userId: alice.id, filename: "notes.pdf" },
  ];
  await db.insert(documentUploads).values(docs);
  await db.insert(documents).values(docs.map((d) => ({ ...d, pageCount: 1 })));
  const block = (documentId: string, seq: number, kind: "heading" | "paragraph", text: string) => ({
    documentId,
    seq,
    kind,
    level: kind === "heading" ? (1 as const) : null,
    text,
    pageStart: 1,
    pageEnd: 1,
  });
  await db
    .insert(documentBlocks)
    .values([
      block(bookId, 0, "heading", "Intro"),
      block(bookId, 1, "paragraph", "First words."),
      block(bookId, 2, "heading", "Middle"),
      block(bookId, 3, "paragraph", "Later words."),
      block(notesId, 0, "paragraph", "No heading here."),
    ]);
  await db
    .insert(highlights)
    .values([
      highlight(bookId, 1, "First", 30),
      highlight(notesId, 0, "No heading", 20),
      highlight(bookId, 3, "Later", 10),
    ]);
});

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [alice.id, bob.id]));
  await forgetAllowed([alice, bob]);
});

type Item = {
  id: string;
  quote: string;
  startSeq: number;
  document: { id: string; title: string };
  section: { seq: number; text: string } | null;
};

describe("highlights API", () => {
  test("requires sign-in", async () => {
    expect((await request("/api/highlights", null)).status).toBe(401);
  });

  test("lists all the user's highlights newest first, with document and section", async () => {
    const res = await request("/api/highlights", alice);
    expect(res.status).toBe(200);
    const { highlights: items } = (await res.json()) as { highlights: Item[] };
    expect(items.map((h) => h.quote)).toEqual(["Later", "No heading", "First"]);
    expect(items[0]).toMatchObject({
      startSeq: 3,
      document: { id: bookId, title: "The Book v2" },
      section: { seq: 2, text: "Middle" },
    });
    expect(items[1]).toMatchObject({ document: { id: notesId, title: "notes" }, section: null });
    expect(items[2]!.section).toEqual({ seq: 0, text: "Intro" });
    expect(items[0]).not.toHaveProperty("userId");
  });

  test("limit, and other users see nothing", async () => {
    const limited = (await (await request("/api/highlights?limit=1", alice)).json()) as {
      highlights: Item[];
    };
    expect(limited.highlights.map((h) => h.quote)).toEqual(["Later"]);
    expect((await request("/api/highlights?limit=0", alice)).status).toBe(400);

    const theirs = (await (await request("/api/highlights", bob)).json()) as {
      highlights: Item[];
    };
    expect(theirs.highlights).toEqual([]);
  });
});
