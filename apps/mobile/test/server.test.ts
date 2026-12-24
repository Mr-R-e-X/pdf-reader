import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { configure, migrate, type Db, type Platform } from "@pdf-reader/local-core";
import { createLocalApp } from "../src/server/local";
import { createParserQueue } from "../src/server/parser-queue";
import {
  FILE_HEADER,
  installWebGlobals,
  MiniHeaders,
  MiniRequest,
  MiniResponse,
  toReply,
} from "../src/server/web";

/**
 * The phone's server on React Native's terms: Hono runs on the small
 * Request/Response in server/web.ts (Bun's own are swapped out), with the
 * real local API over SQLite.
 */
const FIXTURE = join(import.meta.dir, "../../pdf-reader/fixtures/4449.pdf");
const saved = {
  Headers: globalThis.Headers,
  Request: globalThis.Request,
  Response: globalThis.Response,
};
let dir: string;
let db: Db;
let app: ReturnType<typeof createLocalApp>;
let queue: ReturnType<typeof createParserQueue>;
const KEY = "test-key";

function nodePlatform(pdfDir: string): Platform {
  const path = (id: string) => join(pdfDir, `${id}.pdf`);
  return {
    randomUUID,
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
    sha256: async (bytes) => createHash("sha256").update(bytes).digest("hex"),
    pdfs: {
      async write(id, bytes) {
        mkdirSync(pdfDir, { recursive: true });
        writeFileSync(path(id), bytes);
      },
      async read(id) {
        return existsSync(path(id)) ? new Uint8Array(readFileSync(path(id))) : null;
      },
      async size(id) {
        return existsSync(path(id)) ? readFileSync(path(id)).byteLength : null;
      },
      async remove(id) {
        rmSync(path(id), { force: true });
      },
      async response(id, headers) {
        if (!existsSync(path(id))) return null;
        return new Response(null, {
          headers: { ...headers, [FILE_HEADER]: pathToFileURL(path(id)).href },
        });
      },
      async download() {
        throw new Error("not in this test");
      },
      async upload() {
        throw new Error("not in this test");
      },
    },
  };
}

beforeAll(() => {
  installWebGlobals();
  dir = mkdtempSync(join(tmpdir(), "margin-mobile-"));
  const renderer = join(dir, "renderer");
  mkdirSync(join(renderer, "assets"), { recursive: true });
  mkdirSync(join(renderer, "_parser"), { recursive: true });
  writeFileSync(join(renderer, "index.html"), "<!doctype html>app");
  writeFileSync(join(renderer, "assets", "app.js"), "console.log(1)");
  writeFileSync(join(renderer, "_parser", "index.html"), "parser");
  const sqlite = new DatabaseSync(":memory:");
  configure(sqlite);
  migrate(sqlite, randomUUID);
  db = sqlite;
  queue = createParserQueue({ onGiveUp: () => {} });
  app = createLocalApp({
    db,
    platform: nodePlatform(join(dir, "pdfs")),
    key: KEY,
    rendererRoot: () => pathToFileURL(renderer).href,
    exists: (uri) => existsSync(new URL(uri)),
    queue,
    api: {},
  });
});

afterAll(() => {
  Object.assign(globalThis, saved);
  rmSync(dir, { recursive: true, force: true });
});

const cookie = { cookie: `margin_key=${KEY}` };

async function call(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: Uint8Array | string } = {},
) {
  const response = (await app.fetch(
    new MiniRequest(`http://127.0.0.1:47821${path}`, init) as unknown as Request,
  )) as unknown as MiniResponse;
  expect(response).toBeInstanceOf(MiniResponse);
  return response;
}

function multipart(name: string, bytes: Uint8Array) {
  const boundary = "----margintest";
  const head = new TextEncoder().encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n`,
  );
  const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return {
    body,
    headers: { ...cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

describe("the phone's local server", () => {
  test("globals are the Hermes-safe ones", () => {
    expect(new Response("x")).toBeInstanceOf(MiniResponse);
    expect(new Headers({ A: "1" })).toBeInstanceOf(MiniHeaders);
  });

  test("the page gets its key as a cookie; the API needs it", async () => {
    expect((await call("/api/documents")).status).toBe(403);
    expect((await call("/api/documents", { headers: { cookie: "margin_key=nope" } })).status).toBe(
      403,
    );
    expect((await call("/?key=wrong")).status).toBe(403);

    const login = await call("/?key=test-key");
    expect(login.status).toBe(302);
    expect(login.headers.get("location")).toBe("/");
    expect(login.headers.get("set-cookie")).toContain("HttpOnly");

    const list = await call("/api/documents", { headers: cookie });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ items: [] });
  });

  test("pages come from the renderer as files the native server streams", async () => {
    const page = await toReply(await call("/library"));
    expect(page.file).toEndWith("/renderer/index.html");
    expect(page.headers["content-type"]).toContain("text/html");
    const asset = await toReply(await call("/assets/app.js"));
    expect(asset.file).toEndWith("/assets/app.js");
    expect(asset.headers["cache-control"]).toContain("immutable");
    expect((await call("/assets/missing.js")).status).toBe(404);
    expect((await call("/../../etc/passwd.txt")).status).toBe(404);
    const parser = await call("/_parser/");
    expect(parser.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect((await toReply(parser)).file).toEndWith("/_parser/index.html");
    expect((await call("/api/nope", { headers: cookie })).status).toBe(404);
  });

  test("upload → parser queue → result saved → readable, figures as bytes", async () => {
    const pdf = new Uint8Array(readFileSync(FIXTURE));
    const res = await call("/api/documents", {
      method: "POST",
      ...multipart("Deep work.pdf", pdf),
    });
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };

    // The parser page's side.
    const next = await call("/api/_parser/next", { headers: cookie });
    expect(await next.json()).toEqual({ id });
    const file = await toReply(await call(`/api/_parser/pdf/${id}`, { headers: cookie }));
    expect(file.file).toEndWith(`${id}.pdf`);

    const { parseForReading, shutdownPool } = await import("@pdf-reader/pdf-reader");
    const parsed = await parseForReading(pdf, { concurrency: 1 });
    shutdownPool();
    const body = JSON.stringify({
      ...parsed,
      thumbnail: parsed.thumbnail && {
        width: parsed.thumbnail.width,
        height: parsed.thumbnail.height,
        jpeg: Buffer.from(parsed.thumbnail.jpeg).toString("base64"),
      },
    });
    const saved = await call(`/api/_parser/result/${id}`, {
      method: "POST",
      headers: { ...cookie, "content-type": "application/json" },
      body,
    });
    expect(saved.status).toBe(204);

    const status = await call(`/api/documents/${id}/status`, { headers: cookie });
    expect(await status.json()).toEqual({ status: "completed" });

    // Binary answers: the reason the phone has its own Response.
    const thumb = await toReply(await call(`/api/documents/${id}/thumbnail`, { headers: cookie }));
    expect(thumb.status).toBe(200);
    expect(thumb.headers["content-type"]).toBe("image/jpeg");
    expect(thumb.body![0]).toBe(0xff);
    expect(thumb.body![1]).toBe(0xd8);

    const content = (await (
      await call(`/api/documents/${id}/content`, { headers: cookie })
    ).json()) as {
      blocks: Array<{ seq: number; kind: string }>;
    };
    const figure = content.blocks.find((b) => b.kind === "figure")!;
    const png = await toReply(
      await call(`/api/documents/${id}/figures/${figure.seq}`, { headers: cookie }),
    );
    expect([...png.body!.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    // Search without SQLite's js_lower (the phone has none).
    const search = (await (
      await call(`/api/documents/${id}/search?q=THE`, { headers: cookie })
    ).json()) as {
      results: unknown[];
    };
    expect(search.results.length).toBeGreaterThan(0);
  });

  test("a parse that fails is reported on the library item", async () => {
    const pdf = new Uint8Array(readFileSync(FIXTURE));
    pdf[pdf.length - 1] = 0x20; // different bytes, same PDF
    const res = await call("/api/documents", { method: "POST", ...multipart("broken.pdf", pdf) });
    const { id } = (await res.json()) as { id: string };
    expect(await (await call("/api/_parser/next", { headers: cookie })).json()).toEqual({ id });
    await call(`/api/_parser/failed/${id}`, {
      method: "POST",
      headers: { ...cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "PasswordException" }),
    });
    const { items } = (await (await call("/api/documents", { headers: cookie })).json()) as {
      items: Array<{ id: string; status: string; error: string | null }>;
    };
    expect(items.find((i) => i.id === id)).toMatchObject({
      status: "failed",
      error: expect.stringContaining("password"),
    });
  });
});

describe("parser queue", () => {
  test("long poll gets work queued later; a crash retries once, then gives up", async () => {
    const given: string[] = [];
    const q = createParserQueue({ onGiveUp: (id) => given.push(id) });
    const waiting = q.next(1000);
    q.enqueue("a");
    expect(await waiting).toBe("a");
    q.crashed();
    expect(await q.next(10)).toBe("a");
    q.crashed();
    expect(given).toEqual(["a"]);
    expect(await q.next(10)).toBeNull();
  });
});
