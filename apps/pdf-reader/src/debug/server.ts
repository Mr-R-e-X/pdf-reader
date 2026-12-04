#!/usr/bin/env bun
import { join, resolve } from "node:path";
import { parsePdfPage, parsePdf } from "../index.ts";
import type { ParsedPage } from "../types.ts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const fileArg = args[0];
if (!fileArg) {
  console.error("Usage: bun run debug <file.pdf> [--port 8787]");
  process.exit(1);
}

let port = 8787;
const portIdx = process.argv.indexOf("--port");
if (portIdx !== -1) {
  port = Number(process.argv[portIdx + 1]);
}

const pdfPath = resolve(fileArg);
const pdfBytes = new Uint8Array(await Bun.file(pdfPath).arrayBuffer());
const docMeta = await parsePdf(pdfBytes, { pages: [1] });
const pageCount = docMeta.pageCount;

const root = join(import.meta.dir);
const pdfjsRoot = resolve(import.meta.dir, "../../node_modules/pdfjs-dist/build");

const pageCache = new Map<number, ParsedPage>();
if (docMeta.pages[0]) {
  pageCache.set(1, docMeta.pages[0]);
}

async function getPage(n: number): Promise<ParsedPage> {
  const hit = pageCache.get(n);
  if (hit) return hit;
  const page = await parsePdfPage(pdfBytes, n);
  pageCache.set(n, page);
  return page;
}

const server = Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(Bun.file(join(root, "viewer.html")), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname === "/viewer.js") {
      return new Response(Bun.file(join(root, "viewer.js")), {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    }

    if (url.pathname === "/file.pdf") {
      // Slice so a transfer from the browser's pdf.js cannot detach our buffer.
      return new Response(pdfBytes.slice(), {
        headers: { "content-type": "application/pdf" },
      });
    }

    if (url.pathname.startsWith("/pdfjs/")) {
      const name = url.pathname.slice("/pdfjs/".length);
      if (name.includes("..")) return new Response("Nope", { status: 400 });
      const file = Bun.file(join(pdfjsRoot, name));
      if (!(await file.exists())) return new Response("Not found", { status: 404 });
      return new Response(file, {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    }

    if (url.pathname === "/api/meta") {
      return Response.json({
        file: pdfPath,
        pageCount,
      });
    }

    const pageMatch = url.pathname.match(/^\/api\/page\/(\d+)$/);
    if (pageMatch) {
      const n = Number(pageMatch[1]);
      if (n < 1 || n > pageCount) {
        return Response.json({ error: "out of range" }, { status: 404 });
      }
      return Response.json(await getPage(n));
    }

    return new Response("Not found", { status: 404 });
  },
});

console.log(`Debug viewer: http://localhost:${server.port}`);
console.log(`PDF: ${pdfPath} (${pageCount} pages)`);
