/**
 * The PDF parser, in its own process (see main/parser-host.ts) so a large
 * book never stalls the window. It parses one upload at a time (each on several worker
 * threads) and writes the result straight into the library database.
 *
 * Messages in: `{ type: "parse", id, path }`.
 * Messages out: `{ type: "started" | "finished", id, result? }`.
 */
import { setParserWorkerUrl } from "@pdf-reader/pdf-reader";
import { openDatabase } from "../core/db.ts";
import { processUpload } from "../core/process-upload.ts";

export type ParserRequest = { type: "parse"; id: string; path: string };
export type ParserEvent =
  | { type: "started"; id: string }
  | { type: "finished"; id: string; status: string; error?: string };

// Bundled next to this file (see scripts/build.ts).
setParserWorkerUrl(new URL("./parser-worker.mjs", import.meta.url));

const dbPath = process.argv[2];
if (!dbPath) throw new Error("parser: missing database path");
const db = openDatabase(dbPath);
if (!process.send) throw new Error("parser: must be started with an IPC channel");

const queue: ParserRequest[] = [];
let busy = false;

process.on("message", (data: ParserRequest) => {
  if (data?.type !== "parse") return;
  if (queue.some((job) => job.id === data.id)) return;
  queue.push(data);
  void pump();
});

async function pump() {
  if (busy) return;
  busy = true;
  try {
    for (let job = queue.shift(); job; job = queue.shift()) {
      send({ type: "started", id: job.id });
      const started = performance.now();
      const result = await processUpload(db, job.id, job.path);
      console.log(
        `[parser] ${job.id} ${result.status} in ${Math.round(performance.now() - started)} ms`,
        result.status === "completed" ? `(${result.pageCount} pages)` : "",
      );
      send({
        type: "finished",
        id: job.id,
        status: result.status,
        error: result.status === "failed" ? result.error : undefined,
      });
    }
  } finally {
    busy = false;
  }
}

function send(event: ParserEvent) {
  process.send?.(event);
}

// The app quit (or the host died): don't linger.
process.on("disconnect", () => process.exit(0));
