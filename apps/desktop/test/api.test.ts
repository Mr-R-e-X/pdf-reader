import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shutdownPool } from "@pdf-reader/pdf-reader";
import { createLocalApi } from "../src/core/api.ts";
import { openDatabase, type Db } from "../src/core/db.ts";
import { pendingUploads, processUpload, UNREADABLE_PDF } from "../src/core/process-upload.ts";

const FIXTURE = join(import.meta.dir, "../../pdf-reader/fixtures/4449.pdf");

let db: Db;
let pdfDir: string;
let app: ReturnType<typeof createLocalApi>;
const queued: Array<{ id: string; path: string }> = [];

beforeAll(() => {
  db = openDatabase(":memory:");
  pdfDir = mkdtempSync(join(tmpdir(), "margin-test-"));
  app = createLocalApi({ db, pdfDir, enqueue: (id, path) => queued.push({ id, path }) });
});

afterAll(() => {
  shutdownPool();
  rmSync(pdfDir, { recursive: true, force: true });
});

function call(path: string, init?: RequestInit) {
  return app.request(`http://app${path}`, init);
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function upload(name: string, bytes: Uint8Array<ArrayBuffer>) {
  const body = new FormData();
  body.append("file", new File([bytes], name, { type: "application/pdf" }));
  return call("/api/documents", { method: "POST", body });
}

describe("local API", () => {
  let id: string;

  test("refuses files that aren't PDFs", async () => {
    const res = await upload("notes.pdf", new TextEncoder().encode("hello"));
    expect(res.status).toBe(415);
  });

  test("upload → processing → parsed on this computer", async () => {
    const res = await upload("deep_work-notes.pdf", new Uint8Array(readFileSync(FIXTURE)));
    expect(res.status).toBe(202);
    id = ((await res.json()) as { id: string }).id;
    expect(existsSync(join(pdfDir, `${id}.pdf`))).toBe(true);
    expect(queued.at(-1)?.id).toBe(id);
    expect(pendingUploads(db)).toEqual([id]);

    const before = (await (await call("/api/documents")).json()) as { items: any[] };
    expect(before.items[0]).toMatchObject({ id, status: "processing", title: "deep work notes" });
    expect(await (await call(`/api/documents/${id}/status`)).json()).toMatchObject({
      status: "processing",
    });

    const result = await processUpload(db, id, queued.at(-1)!.path, { concurrency: 2 });
    expect(result.status).toBe("completed");
    expect(pendingUploads(db)).toEqual([]);
    expect(await (await call(`/api/documents/${id}/status`)).json()).toEqual({
      status: "completed",
    });
  });

  test("library, outline, content, search, thumbnail", async () => {
    const { items } = (await (await call("/api/documents")).json()) as { items: any[] };
    expect(items[0]).toMatchObject({
      id,
      status: "completed",
      progress: 0,
      finished: false,
      hasThumbnail: true,
      highlightCount: 0,
    });
    expect(items[0].pageCount).toBeGreaterThan(0);
    expect(items[0].wordCount).toBeGreaterThan(0);

    const outline = (await (await call(`/api/documents/${id}/outline`)).json()) as any;
    expect(outline.blocks.length).toBeGreaterThan(0);
    expect(Object.keys(outline.blocks[0]).sort()).toEqual(
      ["chars", "heading", "kind", "level", "pageEnd", "pageStart", "seq", "words"].sort(),
    );

    const content = (await (
      await call(`/api/documents/${id}/content?fromPage=1&toPage=1`)
    ).json()) as any;
    expect(content.blocks.every((b: any) => b.pageStart <= 1 && Array.isArray(b.marks))).toBe(true);

    const word = content.blocks.find((b: any) => b.text.length > 10).text.split(/\s+/)[0];
    const search = (await (
      await call(`/api/documents/${id}/search?q=${encodeURIComponent(word)}`)
    ).json()) as any;
    expect(search.results.length).toBeGreaterThan(0);
    expect(search.results[0].match.toLowerCase()).toBe(word.toLowerCase());

    const thumb = await call(`/api/documents/${id}/thumbnail`);
    expect(thumb.headers.get("content-type")).toBe("image/jpeg");
  });

  test("annotations, progress, sessions and stats", async () => {
    const outline = (await (await call(`/api/documents/${id}/outline`)).json()) as any;
    const block = outline.blocks.find((b: any) => b.kind === "paragraph" && b.chars > 20);

    const bookmark = await call(
      `/api/documents/${id}/annotations/bookmarks`,
      json("POST", { seq: block.seq }),
    );
    expect(bookmark.status).toBe(201);

    const created = await call(
      `/api/documents/${id}/annotations/highlights`,
      json("POST", {
        startSeq: block.seq,
        startOffset: 0,
        endSeq: block.seq,
        endOffset: 10,
        color: "yellow",
      }),
    );
    expect(created.status).toBe(201);
    const highlight = (await created.json()) as any;
    expect(highlight.quote.length).toBe(10);

    const patched = (await (
      await call(
        `/api/documents/${id}/annotations/highlights/${highlight.id}`,
        json("PATCH", { note: "worth it" }),
      )
    ).json()) as any;
    expect(patched).toMatchObject({ note: "worth it", color: "yellow" });

    expect(
      (
        await call(
          `/api/documents/${id}/annotations/progress`,
          json("PUT", { seq: block.seq, offset: 5 }),
        )
      ).status,
    ).toBe(204);

    const sessionId = crypto.randomUUID();
    const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
    const totals = {
      startedAt,
      activeSeconds: 300,
      startSeq: 0,
      endSeq: block.seq,
      pagesRead: 2,
      wordsRead: 900,
    };
    expect(
      (await call(`/api/documents/${id}/sessions/${sessionId}`, json("PUT", totals))).status,
    ).toBe(204);
    // A retried, older heartbeat never lowers the totals.
    await call(
      `/api/documents/${id}/sessions/${sessionId}`,
      json("PUT", { ...totals, activeSeconds: 100 }),
    );

    const annotations = (await (await call(`/api/documents/${id}/annotations`)).json()) as any;
    expect(annotations.bookmarks).toHaveLength(1);
    expect(annotations.highlights).toHaveLength(1);
    expect(annotations.progress).toEqual({ seq: block.seq, offset: 5 });

    const notebook = (await (await call("/api/highlights")).json()) as any;
    expect(notebook.highlights[0].document).toEqual({ id, title: "deep work notes" });

    const summary = (await (await call("/api/stats/summary?tz=Asia/Kolkata")).json()) as any;
    expect(summary.week.minutes).toBe(5);
    expect(summary.week.highlights).toBe(1);
    expect(summary.streak.readToday).toBe(true);
    expect(summary.calendar.days).toHaveLength(35);
    expect(summary.continue).toMatchObject({ documentId: id, title: "deep work notes" });
    expect(summary.library).toEqual({ documents: 1, finished: 0, highlights: 1 });

    const detail = (await (await call("/api/stats/detail?tz=UTC&weeks=4")).json()) as any;
    expect(detail.weekly).toHaveLength(4);
    expect(detail.totals).toMatchObject({ minutes: 5, sessions: 1 });
    expect(detail.topDocuments[0]).toMatchObject({ documentId: id, minutes: 5 });
    expect(detail.timeOfDay).toHaveLength(24);
  });

  test("delete keeps reading history and records a tombstone", async () => {
    expect((await call(`/api/documents/${id}`, { method: "DELETE" })).status).toBe(204);
    expect(existsSync(join(pdfDir, `${id}.pdf`))).toBe(false);
    expect((await call(`/api/documents/${id}/outline`)).status).toBe(404);
    const detail = (await (await call("/api/stats/detail?tz=UTC&weeks=1")).json()) as any;
    expect(detail.totals.minutes).toBe(5);
    expect(db.prepare("SELECT entity FROM tombstones WHERE id = ?").get(id)).toEqual({
      entity: "document",
    });
  });

  test("an unreadable PDF fails with the reader-facing message", async () => {
    const res = await upload("broken.pdf", new TextEncoder().encode("%PDF-1.7\nnot really"));
    const { id: broken } = (await res.json()) as { id: string };
    const result = await processUpload(db, broken, queued.at(-1)!.path);
    expect(result).toEqual({ status: "failed", error: UNREADABLE_PDF });
    const status = (await (await call(`/api/documents/${broken}/status`)).json()) as any;
    expect(status).toEqual({ status: "failed", error: UNREADABLE_PDF });
  });
});

describe("folders", () => {
  let fdb: Db;
  let fapp: ReturnType<typeof createLocalApi>;
  const send = (path: string, init?: RequestInit) => fapp.request(`http://app${path}`, init);

  beforeAll(() => {
    fdb = openDatabase(":memory:");
    fapp = createLocalApi({ db: fdb, pdfDir, enqueue: () => {} });
  });

  async function add(name: string, folderId?: string) {
    const body = new FormData();
    body.append("file", new File([readFileSync(FIXTURE)], name, { type: "application/pdf" }));
    if (folderId) body.append("folderId", folderId);
    const res = await send("/api/documents", { method: "POST", body });
    expect(res.status).toBe(202);
    return ((await res.json()) as { id: string }).id;
  }

  test("create, list, rename; names are unique ignoring case", async () => {
    const created = await send("/api/folders", json("POST", { name: "  Papers " }));
    expect(created.status).toBe(201);
    const papers = (await created.json()) as any;
    expect(papers).toMatchObject({ name: "Papers", documentCount: 0 });

    const dup = await send("/api/folders", json("POST", { name: "papers" }));
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as any).error).toBe("There's already a folder called “Papers”.");
    expect((await send("/api/folders", json("POST", { name: "   " }))).status).toBe(400);

    await send("/api/folders", json("POST", { name: "Books" }));
    const renamed = await send(`/api/folders/${papers.id}`, json("PATCH", { name: "Research" }));
    expect(((await renamed.json()) as any).name).toBe("Research");
    // Renaming to its own name in another case is fine.
    expect(
      (await send(`/api/folders/${papers.id}`, json("PATCH", { name: "research" }))).status,
    ).toBe(200);

    const list = (await (await send("/api/folders")).json()) as any;
    expect(list.folders.map((f: any) => f.name)).toEqual(["Books", "research"]);
  });

  test("upload into a folder, move, and delete the folder (PDFs stay)", async () => {
    const { folders } = (await (await send("/api/folders")).json()) as any;
    const [books, research] = folders;
    const a = await add("a.pdf", books.id);
    const b = await add("b.pdf");
    const unknownFolder = new FormData();
    unknownFolder.append(
      "file",
      new File([readFileSync(FIXTURE)], "c.pdf", { type: "application/pdf" }),
    );
    unknownFolder.append("folderId", crypto.randomUUID());
    expect((await send("/api/documents", { method: "POST", body: unknownFolder })).status).toBe(
      404,
    );

    const items = async () =>
      Object.fromEntries(
        ((await (await send("/api/documents")).json()) as any).items.map((i: any) => [
          i.filename,
          i.folderId,
        ]),
      );
    expect(await items()).toEqual({ "a.pdf": books.id, "b.pdf": null });

    const moved = await send(`/api/documents/${b}/folder`, json("PUT", { folderId: research.id }));
    expect(moved.status).toBe(200);
    expect(await items()).toEqual({ "a.pdf": books.id, "b.pdf": research.id });
    const counts = (await (await send("/api/folders")).json()) as any;
    expect(counts.folders.map((f: any) => f.documentCount)).toEqual([1, 1]);

    expect((await send(`/api/folders/${books.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await items()).toEqual({ "a.pdf": null, "b.pdf": research.id });
    expect(fdb.prepare("SELECT entity FROM tombstones WHERE id = ?").get(books.id)).toEqual({
      entity: "folder",
    });
    expect(
      (await send(`/api/documents/${a}/folder`, json("PUT", { folderId: books.id }))).status,
    ).toBe(404);
    expect((await send(`/api/documents/${a}/folder`, json("PUT", { folderId: null }))).status).toBe(
      200,
    );
  });
});

describe("books parsed by an older parser version", () => {
  let udb: Db;
  let uapp: ReturnType<typeof createLocalApi>;
  let id: string;
  const get = async (path: string) => (await uapp.request(`http://app${path}`)).json() as any;
  const lead = "The computation takes a set of input";

  /** A parsed book whose stored text looks like version 1's: extra footers, other seqs. */
  beforeEach(async () => {
    udb = openDatabase(":memory:");
    uapp = createLocalApi({ db: udb, pdfDir, enqueue: () => {} });
    const body = new FormData();
    body.append("file", new File([readFileSync(FIXTURE)], "a.pdf", { type: "application/pdf" }));
    const res = await uapp.request("http://app/api/documents", { method: "POST", body });
    id = ((await res.json()) as { id: string }).id;
    await processUpload(udb, id, join(pdfDir, `${id}.pdf`), { concurrency: 2 });

    udb.exec("UPDATE document_blocks SET seq = -1 - seq * 2");
    udb.exec("UPDATE document_blocks SET seq = -1 - seq");
    udb.exec(`INSERT INTO document_blocks (document_id, seq, kind, text, page_start, page_end, words)
      SELECT document_id, seq + 1, 'paragraph', 'Some Section | ' || seq, page_start, page_start, 2
      FROM document_blocks WHERE kind != 'figure'`);
    udb.exec("UPDATE documents SET parser_version = 1");
  });

  const oldSeq = () =>
    (
      udb.prepare("SELECT seq FROM document_blocks WHERE text LIKE ?").get(`${lead}%`) as {
        seq: number;
      }
    ).seq;

  test("are parsed again in place, keeping position, bookmarks and highlights", async () => {
    const seq = oldSeq();
    const post = (path: string, method: string, body: unknown) =>
      uapp.request(`http://app/api/documents/${id}/annotations/${path}`, json(method, body));
    await post("progress", "PUT", { seq, offset: 4 });
    await post("bookmarks", "POST", { seq });
    await post("bookmarks", "POST", { seq: seq + 1 }); // on a footer that goes away
    const range = { startSeq: seq, startOffset: 4, endSeq: seq, endOffset: 15 };
    await post("highlights", "POST", { ...range, color: "green", note: "keep me" });

    expect(pendingUploads(udb)).toEqual([id]);
    expect((await get("/api/documents")).items[0].status).toBe("processing");
    expect((await uapp.request(`http://app/api/documents/${id}/outline`)).status).toBe(503);

    const result = await processUpload(udb, id, join(pdfDir, `${id}.pdf`), { concurrency: 2 });
    expect(result.status).toBe("completed");
    expect(pendingUploads(udb)).toEqual([]);

    const { blocks } = await get(`/api/documents/${id}/content`);
    expect(blocks.some((b: any) => b.text.startsWith("Some Section"))).toBe(false);
    const now = blocks.find((b: any) => b.text.startsWith(lead));
    expect(now.seq).not.toBe(seq);
    const annotations = await get(`/api/documents/${id}/annotations`);
    expect(annotations.progress).toEqual({ seq: now.seq, offset: 4 });
    expect(annotations.bookmarks).toHaveLength(2);
    expect(annotations.bookmarks.map((b: any) => b.seq)).toContain(now.seq);
    expect(annotations.highlights).toHaveLength(1);
    const [h] = annotations.highlights;
    expect(h).toMatchObject({ startSeq: now.seq, endSeq: now.seq, note: "keep me" });
    expect(now.text.slice(h.startOffset, h.endOffset)).toBe("computation");
    expect(h.quote).toBe("computation");
  });

  test("keep their old text when parsing again fails", async () => {
    const seq = oldSeq();
    const result = await processUpload(udb, id, join(pdfDir, "missing.pdf"));
    expect(result.status).toBe("failed");
    expect(pendingUploads(udb)).toEqual([]);
    expect(oldSeq()).toBe(seq);
    const [item] = (await get("/api/documents")).items;
    expect(item).toMatchObject({ status: "completed", error: null });
  });
});

describe("private PDFs", () => {
  test("shared by default; can be kept private, even while being read", async () => {
    const pdb = openDatabase(":memory:");
    const papp = createLocalApi({ db: pdb, pdfDir, enqueue: () => {} });
    const send = (path: string, init?: RequestInit) => papp.request(`http://app${path}`, init);
    const body = new FormData();
    body.append(
      "file",
      new File([readFileSync(FIXTURE)], "diary.pdf", { type: "application/pdf" }),
    );
    const { id } = (await (await send("/api/documents", { method: "POST", body })).json()) as {
      id: string;
    };
    const items = async () =>
      ((await (await send("/api/documents")).json()) as { items: any[] }).items;
    expect((await items())[0]).toMatchObject({ id, status: "processing", isPrivate: false });

    const res = await send(`/api/documents/${id}/private`, json("PUT", { isPrivate: true }));
    expect(await res.json()).toEqual({ id, isPrivate: true });
    expect((await items())[0]).toMatchObject({ id, isPrivate: true });

    await send(`/api/documents/${id}/private`, json("PUT", { isPrivate: false }));
    expect((await items())[0]).toMatchObject({ isPrivate: false });

    const missing = "00000000-0000-4000-8000-00000000abcd";
    expect(
      (await send(`/api/documents/${missing}/private`, json("PUT", { isPrivate: true }))).status,
    ).toBe(404);
    expect(
      (await send(`/api/documents/${id}/private`, json("PUT", { isPrivate: "yes" }))).status,
    ).toBe(400);
  });
});
