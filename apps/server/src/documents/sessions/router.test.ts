// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { forgetAllowed, request, testUsers } from "../../lib/test-auth.ts";

const [alice, bob] = testUsers("alice", "bob");

const { db } = await import("#db/client");
const { documents, documentUploads, readingSessions, user } = await import("#db/schema");
const { eq, inArray } = await import("drizzle-orm");

const aliceDoc = crypto.randomUUID();
const aliceOtherDoc = crypto.randomUUID();
const bobDoc = crypto.randomUUID();

function put(
  documentId: string,
  sessionId: string,
  as: typeof alice | null,
  body: Record<string, unknown>,
) {
  return request(`/api/documents/${documentId}/sessions/${sessionId}`, as, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

function totals(overrides: Record<string, unknown> = {}) {
  return {
    startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    activeSeconds: 120,
    startSeq: 2,
    endSeq: 5,
    pagesRead: 3,
    wordsRead: 600,
    ...overrides,
  };
}

async function sessionRow(id: string) {
  const [row] = await db.select().from(readingSessions).where(eq(readingSessions.id, id));
  return row;
}

beforeAll(async () => {
  await db.insert(user).values([alice, bob]);
  const docs = [
    { id: aliceDoc, userId: alice.id },
    { id: aliceOtherDoc, userId: alice.id },
    { id: bobDoc, userId: bob.id },
  ];
  await db.insert(documentUploads).values(docs.map((d) => ({ ...d, filename: "a.pdf" })));
  await db.insert(documents).values(docs.map((d) => ({ ...d, filename: "a.pdf", pageCount: 9 })));
});

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, [alice.id, bob.id]));
  await forgetAllowed([alice, bob]);
});

describe("reading sessions API", () => {
  test("requires sign-in and a valid body", async () => {
    const id = crypto.randomUUID();
    expect((await put(aliceDoc, id, null, totals())).status).toBe(401);
    expect((await put(aliceDoc, id, alice, totals({ activeSeconds: 50_000 }))).status).toBe(400);
    expect((await put(aliceDoc, id, alice, totals({ startedAt: "yesterday" }))).status).toBe(400);
    expect((await put(aliceDoc, "not-a-uuid", alice, totals())).status).toBe(400);
  });

  test("only works on the user's own documents and sessions", async () => {
    const id = crypto.randomUUID();
    expect((await put(bobDoc, id, alice, totals())).status).toBe(404);
    expect((await put(aliceDoc, id, alice, totals())).status).toBe(204);

    // Bob reusing Alice's session id on his own document is refused.
    expect((await put(bobDoc, id, bob, totals({ activeSeconds: 500 }))).status).toBe(404);
    // So is moving the session to another document.
    expect((await put(aliceOtherDoc, id, alice, totals())).status).toBe(404);

    const row = await sessionRow(id);
    expect(row).toMatchObject({ userId: alice.id, documentId: aliceDoc, activeSeconds: 120 });
  });

  test("counters never go down when heartbeats retry or arrive out of order", async () => {
    const id = crypto.randomUUID();
    const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
    expect((await put(aliceDoc, id, alice, totals({ startedAt, activeSeconds: 300 }))).status).toBe(
      204,
    );
    const stale = totals({
      startedAt,
      activeSeconds: 60,
      endSeq: 3,
      pagesRead: 1,
      wordsRead: 100,
    });
    expect((await put(aliceDoc, id, alice, stale)).status).toBe(204);

    const row = await sessionRow(id);
    expect(row).toMatchObject({
      activeSeconds: 300,
      startSeq: 2,
      endSeq: 5,
      pagesRead: 3,
      wordsRead: 600,
    });
  });

  test("active time is capped at the time since the session started (plus slack)", async () => {
    const id = crypto.randomUUID();
    const startedAt = new Date(Date.now() - 30_000).toISOString();
    await put(aliceDoc, id, alice, totals({ startedAt, activeSeconds: 3_000 }));
    expect((await sessionRow(id))!.activeSeconds).toBeLessThanOrEqual(91);

    // A start in the future is pulled back to now.
    const future = crypto.randomUUID();
    await put(
      aliceDoc,
      future,
      alice,
      totals({ startedAt: new Date(Date.now() + 3_600_000).toISOString(), activeSeconds: 600 }),
    );
    const row = (await sessionRow(future))!;
    expect(row.startedAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(row.activeSeconds).toBeLessThanOrEqual(61);
  });

  test("sessions survive deleting the document, with the link cleared", async () => {
    const id = crypto.randomUUID();
    await put(aliceOtherDoc, id, alice, totals());
    const del = await request(`/api/documents/${aliceOtherDoc}`, alice, { method: "DELETE" });
    expect(del.status).toBe(204);
    expect(await sessionRow(id)).toMatchObject({ documentId: null, activeSeconds: 120 });
  });
});
