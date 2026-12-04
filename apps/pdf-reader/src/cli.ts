#!/usr/bin/env bun
import { parsePdf, parsePdfPage } from "./index.ts";

function usage(): never {
  console.error(`Usage:
  bun run parse <file.pdf> [--page N] [--words] [--runs]

Prints ParsedPage (or ParsedDocument) JSON to stdout.`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
  usage();
}

const file = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
if (!file) usage();

let page: number | undefined;
let includeWords = false;
let includeRuns = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === "--page") {
    page = Number(args[++i]);
    if (!Number.isFinite(page) || page < 1) {
      console.error("--page must be a 1-based page number");
      process.exit(1);
    }
  } else if (a === "--words") {
    includeWords = true;
  } else if (a === "--runs") {
    includeRuns = true;
  }
}

const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());

function slimPage(p: Awaited<ReturnType<typeof parsePdfPage>>) {
  return {
    pageNumber: p.pageNumber,
    width: p.width,
    height: p.height,
    rotation: p.rotation,
    ...(includeRuns ? { runs: p.runs } : { runCount: p.runs.length }),
    ...(includeWords ? { words: p.words } : { wordCount: p.words.length }),
    lines: p.lines,
  };
}

if (page !== undefined) {
  const parsed = await parsePdfPage(bytes, page);
  console.log(JSON.stringify(slimPage(parsed), null, 2));
} else {
  const doc = await parsePdf(bytes);
  console.log(
    JSON.stringify(
      {
        pageCount: doc.pageCount,
        pages: doc.pages.map(slimPage),
      },
      null,
      2,
    ),
  );
}
