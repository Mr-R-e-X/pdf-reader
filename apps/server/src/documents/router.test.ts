// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { forgetAllowed, request, testUsers } from "../lib/test-auth.ts";

const [alice, bob] = testUsers("alice", "bob");

const { db } = await import("#db/client");
const { documentBlocks, documentFigures, documentThumbnails, documents, documentUploads, user } =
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

function api(
  path: string,
  as: { id: string; name: string; email: string } | null,
  init: RequestInit = {},
) {
  return request(`/api/documents${path === "/" ? "" : path}`, as, init);
}

beforeAll(async () => {
  await db.insert(user).values([alice, bob]);
  await db
    .insert(documentUploads)
    .values({ id: docId, userId: alice.id, filename: "my_great-book.pdf" });
  await db
    .insert(documents)
    .values({ id: docId, userId: alice.id, filename: "my_great-book.pdf", pageCount: 2 });
  await db.insert(documentBlocks).values(
    BLOCKS.map((b) => ({
      ...b,
      level: b.level ?? null,
      marks: b.seq === 1 ? [{ from: 4, to: 9, style: "bold" as const }] : null,
      documentId: docId,
      // Chapter and first paragraph on page 1, the rest on page 2.
      pageStart: b.seq < 2 ? 1 : 2,
      pageEnd: b.seq < 2 ? 1 : 2,
    })),
  );
  await db
    .insert(documentFigures)
    .values({ documentId: docId, seq: 3, width: 1, height: 1, png: PNG });
});

afterAll(async () => {
  // Cascades to uploads, documents, blocks and annotations.
  await db.delete(user).where(inArray(user.id, [alice.id, bob.id]));
  await forgetAllowed([alice, bob]);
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

  test("upload accepts only PDF files, within the limits", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const pdfWithPages = async (pages: number) => {
      const pdf = await PDFDocument.create();
      for (let n = 0; n < pages; n++) pdf.addPage([612, 792]);
      return pdf.save();
    };
    const upload = (name: string, type: string, body: string | Uint8Array) => {
      const form = new FormData();
      form.append("file", new File([body], name, { type }));
      return api("/", alice, { method: "POST", body: form });
    };
    const PDF = await pdfWithPages(1);

    expect((await upload("notes.txt", "text/plain", "hello")).status).toBe(415);
    // Renamed to .pdf, but not a PDF inside.
    expect((await upload("photo.pdf", "application/pdf", "\x89PNG....")).status).toBe(415);
    // PDF bytes under another file name. (The content type a browser claims
    // isn't trusted: Bun infers it from the name, and the signature decides.)
    expect((await upload("paper.docx", "application/pdf", PDF)).status).toBe(415);
    // Signed like a PDF, but broken inside: refused before it's queued.
    const broken = await upload("broken.pdf", "application/pdf", "%PDF-1.7\n%fake but signed\n");
    expect(broken.status).toBe(422);
    expect(await broken.json()).toEqual({ error: "This PDF is invalid or password-protected." });
    // Over the page limit (1,500): refused up front.
    const huge = await upload("huge.pdf", "application/pdf", await pdfWithPages(1_501));
    expect(huge.status).toBe(413);
    expect(await huge.json()).toEqual({
      error: "This PDF has 1,501 pages; the limit is 1,500.",
    });

    const ok = await upload("Paper.PDF", "application/pdf", PDF);
    expect(ok.status).toBe(202);
    const { id } = (await ok.json()) as { id: string };
    await db.delete(documentUploads).where(inArray(documentUploads.id, [id]));
  });

  test("content by page window; outline; search", async () => {
    type Content = { blocks: Array<{ seq: number }> };
    const window = async (q: string) =>
      ((await (await api(`/${docId}/content?${q}`, alice)).json()) as Content).blocks.map(
        (b) => b.seq,
      );
    expect(await window("fromPage=1&toPage=1")).toEqual([0, 1]);
    expect(await window("fromPage=2&toPage=6")).toEqual([2, 3]);
    expect(await window("fromPage=1&toPage=5")).toEqual([0, 1, 2, 3]);
    expect((await api(`/${docId}/content?fromPage=3&toPage=1`, alice)).status).toBe(400);

    const outline = (await (await api(`/${docId}/outline`, alice)).json()) as {
      pageCount: number;
      blocks: Array<{
        seq: number;
        pageStart: number;
        words: number;
        chars: number;
        heading: string | null;
      }>;
    };
    expect(outline.pageCount).toBe(2);
    expect(outline.blocks.map((b) => [b.seq, b.pageStart, b.words, b.heading])).toEqual([
      [0, 1, 2, "Chapter One"],
      [1, 1, 9, null],
      [2, 2, 3, null],
      [3, 2, 0, null],
    ]);
    expect(outline.blocks[1]!.chars).toBe(BLOCKS[1]!.text.length);
    expect((await api(`/${docId}/outline`, bob)).status).toBe(404);

    const search = async (q: string, as = alice) =>
      api(`/${docId}/search?q=${encodeURIComponent(q)}`, as);
    const hits = (await (await search("PARAGRAPH")).json()) as {
      results: Array<{ seq: number; offset: number; page: number; match: string }>;
    };
    expect(hits.results).toEqual([
      expect.objectContaining({ seq: 2, offset: 7, page: 2, match: "paragraph" }),
    ]);
    // LIKE wildcards are matched literally.
    expect(((await (await search("%_")).json()) as { results: unknown[] }).results).toEqual([]);
    expect((await search("a")).status).toBe(400);
    expect((await search("fox", bob)).status).toBe(404);
  });

  test("cover color: owner sets and clears it, validated, listed", async () => {
    const patch = (body: unknown, as = alice) =>
      api(`/${docId}`, as, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const listed = async () =>
      (
        (await (await api("/", alice)).json()) as {
          items: Array<{ id: string; coverColor: string | null }>;
        }
      ).items.find((i) => i.id === docId)!.coverColor;

    expect(await listed()).toBeNull();
    const res = await patch({ coverColor: "#A07D3B" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: docId, coverColor: "#a07d3b" });
    expect(await listed()).toBe("#a07d3b");

    expect((await patch({ coverColor: "red" })).status).toBe(400);
    expect((await patch({ coverColor: "#12345" })).status).toBe(400);
    expect((await patch({ coverColor: "#123456" }, bob)).status).toBe(404);
    expect(await listed()).toBe("#a07d3b");

    expect((await patch({ coverColor: null })).status).toBe(200);
    expect(await listed()).toBeNull();
  });

  test("thumbnail: 404 until there is one, then served to the owner only", async () => {
    expect((await api(`/${docId}/thumbnail`, alice)).status).toBe(404);
    const listed = async () =>
      (
        (await (await api("/", alice)).json()) as {
          items: Array<{ id: string; hasThumbnail: boolean }>;
        }
      ).items.find((i) => i.id === docId)!.hasThumbnail;
    expect(await listed()).toBe(false);

    const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    await db
      .insert(documentThumbnails)
      .values({ documentId: docId, width: 1, height: 1, jpeg: JPEG });

    const res = await api(`/${docId}/thumbnail`, alice);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await res.arrayBuffer()).equals(JPEG)).toBe(true);
    expect((await api(`/${docId}/thumbnail`, bob)).status).toBe(404);
    expect(await listed()).toBe(true);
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

  test("library items carry title, reading position, counts and time left", async () => {
    const at = (seq: number, offset = 0) =>
      api(`/${docId}/annotations/progress`, alice, {
        method: "PUT",
        body: JSON.stringify({ seq, offset }),
      });
    await api(`/${docId}/annotations/highlights`, alice, {
      method: "POST",
      body: JSON.stringify({ startSeq: 1, startOffset: 0, endSeq: 1, endOffset: 3, color: "pink" }),
    });

    // Halfway through the 9-word fox sentence: 14 words in all, 2 + 4.5 (→ 5) read.
    await at(1, 22);
    const library = (await (await api("/", alice)).json()) as {
      items: Array<Record<string, unknown>>;
    };
    expect(library.items[0]).toMatchObject({
      id: docId,
      filename: "my_great-book.pdf",
      title: "my great book",
      status: "completed",
      page: 1,
      sectionTitle: "Chapter One",
      highlightCount: 1,
      wordCount: 14,
      wordsLeft: 7,
      minutesLeft: 1,
      finished: false,
    });
    expect(typeof library.items[0]!.lastReadAt).toBe("string");

    await at(3);
    const done = (await (await api("/", alice)).json()) as typeof library;
    expect(done.items[0]).toMatchObject({ finished: true, wordsLeft: 0, minutesLeft: 0 });
  });

  test("delete removes the document for its owner only", async () => {
    expect((await api(`/${docId}`, bob, { method: "DELETE" })).status).toBe(404);
    expect((await api(`/${docId}`, alice, { method: "DELETE" })).status).toBe(204);
    expect((await api(`/${docId}/content`, alice)).status).toBe(404);
  });
});
