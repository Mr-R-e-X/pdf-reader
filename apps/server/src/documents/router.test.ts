// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

const run = crypto.randomUUID().slice(0, 8);
const alice = { id: `test-alice-${run}`, name: "Alice", email: `alice-${run}@test.local` };
const bob = { id: `test-bob-${run}`, name: "Bob", email: `bob-${run}@test.local` };

// Sign in by header: `x-test-user: <id>` (no header → signed out).
mock.module("../lib/auth.ts", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get("x-test-user");
        const user = [alice, bob].find((u) => u.id === id);
        return user ? { user, session: {} } : null;
      },
    },
  },
}));

const { app } = await import("../app.ts");
const { db, queryClient } = await import("#db/client");
const { documentBlocks, documentFigures, documents, documentUploads, user } =
  await import("#db/schema");
const { inArray } = await import("drizzle-orm");

const docId = crypto.randomUUID();
const BLOCKS = [
  { seq: 0, kind: "heading" as const, level: 1 as const, text: "Chapter One" },
  { seq: 1, kind: "paragraph" as const, text: "The quick brown fox jumps over the lazy dog." },
  { seq: 2, kind: "paragraph" as const, text: "Second paragraph text." },
  { seq: 3, kind: "figure" as const, text: "" },
];
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function api(path: string, as: { id: string } | null, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (as) headers.set("x-test-user", as.id);
  if (init.body) headers.set("content-type", "application/json");
  return app.request(`/api/documents${path === "/" ? "" : path}`, { ...init, headers });
}

beforeAll(async () => {
  await db.insert(user).values([alice, bob]);
  await db.insert(documentUploads).values({ id: docId, userId: alice.id, filename: "book.pdf" });
  await db
    .insert(documents)
    .values({ id: docId, userId: alice.id, filename: "book.pdf", pageCount: 2 });
  await db.insert(documentBlocks).values(
    BLOCKS.map((b) => ({
      ...b,
      level: b.level ?? null,
      marks: b.seq === 1 ? [{ from: 4, to: 9, style: "bold" as const }] : null,
      documentId: docId,
      pageStart: 1,
      pageEnd: 1,
    })),
  );
  await db
    .insert(documentFigures)
    .values({ documentId: docId, seq: 3, width: 1, height: 1, png: PNG });
});

afterAll(async () => {
  // Cascades to uploads, documents, blocks and annotations.
  await db.delete(user).where(inArray(user.id, [alice.id, bob.id]));
  await queryClient.end();
});

describe("documents API", () => {
  test("requires sign-in", async () => {
    expect((await api("/", null)).status).toBe(401);
    expect((await api(`/${docId}/content`, null)).status).toBe(401);
  });

  test("library lists only the user's documents", async () => {
    const mine = (await (await api("/", alice)).json()) as {
      items: Array<{ id: string; status: string }>;
    };
    expect(mine.items).toEqual([expect.objectContaining({ id: docId, status: "completed" })]);
    const theirs = (await (await api("/", bob)).json()) as { items: unknown[] };
    expect(theirs.items).toEqual([]);
  });

  test("content returns blocks in order, and only to the owner", async () => {
    const res = await api(`/${docId}/content`, alice);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { blocks: Array<{ seq: number; text: string }> };
    expect(body.blocks.map((b) => b.seq)).toEqual([0, 1, 2, 3]);
    expect(body.blocks[1]!.text).toBe(BLOCKS[1]!.text);

    expect((await api(`/${docId}/content`, bob)).status).toBe(404);
    expect((await api(`/${docId}/status`, bob)).status).toBe(404);
    expect((await api(`/${docId}/annotations`, bob)).status).toBe(404);
  });

  test("content carries inline marks and figure sizes; figures are owner-only PNGs", async () => {
    const body = (await (await api(`/${docId}/content`, alice)).json()) as {
      blocks: Array<{ seq: number; marks: unknown[]; figure: unknown }>;
    };
    expect(body.blocks[1]!.marks).toEqual([{ from: 4, to: 9, style: "bold" }]);
    expect(body.blocks[3]!.figure).toEqual({ width: 1, height: 1 });
    expect(body.blocks[0]!.figure).toBeNull();

    const img = await api(`/${docId}/figures/3`, alice);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await api(`/${docId}/figures/3`, bob)).status).toBe(404);
    expect((await api(`/${docId}/figures/1`, alice)).status).toBe(404);
  });

  test("bookmarks: create (idempotent), list, delete", async () => {
    const first = await api(`/${docId}/annotations/bookmarks`, alice, {
      method: "POST",
      body: JSON.stringify({ seq: 1 }),
    });
    expect(first.status).toBe(201);
    const again = await api(`/${docId}/annotations/bookmarks`, alice, {
      method: "POST",
      body: JSON.stringify({ seq: 1, label: "Fox" }),
    });
    const { id } = (await again.json()) as { id: string };

    const bad = await api(`/${docId}/annotations/bookmarks`, alice, {
      method: "POST",
      body: JSON.stringify({ seq: 99 }),
    });
    expect(bad.status).toBe(400);

    let list = (await (await api(`/${docId}/annotations`, alice)).json()) as {
      bookmarks: Array<{ id: string; seq: number; label: string | null }>;
    };
    expect(list.bookmarks).toEqual([expect.objectContaining({ id, seq: 1, label: "Fox" })]);

    expect(
      (await api(`/${docId}/annotations/bookmarks/${id}`, alice, { method: "DELETE" })).status,
    ).toBe(204);
    list = (await (await api(`/${docId}/annotations`, alice)).json()) as typeof list;
    expect(list.bookmarks).toEqual([]);
  });

  test("highlights: quote is computed by the server; edit color/note; delete", async () => {
    const res = await api(`/${docId}/annotations/highlights`, alice, {
      method: "POST",
      body: JSON.stringify({
        startSeq: 1,
        startOffset: 4,
        endSeq: 2,
        endOffset: 6,
        color: "yellow",
      }),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string; quote: string; color: string };
    expect(created.quote).toBe("quick brown fox jumps over the lazy dog.\nSecond");

    const patched = await api(`/${docId}/annotations/highlights/${created.id}`, alice, {
      method: "PATCH",
      body: JSON.stringify({ color: "blue", note: "Remember this" }),
    });
    expect(await patched.json()).toMatchObject({ color: "blue", note: "Remember this" });

    // Bob can't touch Alice's highlight even with its id.
    expect(
      (
        await api(`/${docId}/annotations/highlights/${created.id}`, bob, {
          method: "PATCH",
          body: JSON.stringify({ color: "pink" }),
        })
      ).status,
    ).toBe(404);

    expect(
      (await api(`/${docId}/annotations/highlights/${created.id}`, alice, { method: "DELETE" }))
        .status,
    ).toBe(204);
  });

  test("highlights: rejects reversed, empty, and out-of-range selections", async () => {
    for (const range of [
      { startSeq: 2, startOffset: 0, endSeq: 1, endOffset: 3 },
      { startSeq: 1, startOffset: 5, endSeq: 1, endOffset: 5 },
      { startSeq: 1, startOffset: 0, endSeq: 1, endOffset: 500 },
      { startSeq: 1, startOffset: 0, endSeq: 9, endOffset: 1 },
    ]) {
      const res = await api(`/${docId}/annotations/highlights`, alice, {
        method: "POST",
        body: JSON.stringify({ ...range, color: "green" }),
      });
      expect(res.status).toBe(400);
    }
  });

  test("reading progress is saved and reflected in the library", async () => {
    const put = await api(`/${docId}/annotations/progress`, alice, {
      method: "PUT",
      body: JSON.stringify({ seq: 3, offset: 0 }),
    });
    expect(put.status).toBe(204);
    const list = (await (await api(`/${docId}/annotations`, alice)).json()) as {
      progress: unknown;
    };
    expect(list.progress).toEqual({ seq: 3, offset: 0 });

    const library = (await (await api("/", alice)).json()) as {
      items: Array<{ progress: number }>;
    };
    expect(library.items[0]!.progress).toBe(1);
  });

  test("delete removes the document for its owner only", async () => {
    expect((await api(`/${docId}`, bob, { method: "DELETE" })).status).toBe(404);
    expect((await api(`/${docId}`, alice, { method: "DELETE" })).status).toBe(204);
    expect((await api(`/${docId}/content`, alice)).status).toBe(404);
  });
});
