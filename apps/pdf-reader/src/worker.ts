import { extractPages, openPdf } from "./extract.ts";
import type { ParsedPage } from "./types.ts";

export type ChunkRequest = { id: number; bytes: Uint8Array; pages: number[] };
export type ChunkResponse =
  // Pages travel as a JSON string: far cheaper than structured-cloning
  // thousands of small objects across threads.
  { id: number; pagesJson: string } | { id: number; error: { name: string; message: string } };

import { parentPort } from "node:worker_threads";

async function parseChunk(bytes: Uint8Array, pageNumbers: number[]): Promise<ParsedPage[]> {
  const doc = await openPdf(bytes);
  try {
    return await extractPages(doc, pageNumbers);
  } finally {
    await doc.destroy();
  }
}

async function handle({ id, bytes, pages }: ChunkRequest): Promise<ChunkResponse> {
  let response: ChunkResponse;
  try {
    response = { id, pagesJson: JSON.stringify(await parseChunk(bytes, pages)) };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    response = { id, error: { name: err.name, message: err.message } };
  }
  return response;
}

if (
  "Bun" in globalThis ||
  typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== "undefined"
) {
  // Bun or browser web Worker: the global scope is the worker scope.
  const scope = globalThis as unknown as Worker;
  scope.onmessage = async (event: MessageEvent<ChunkRequest>) => {
    scope.postMessage(await handle(event.data));
  };
} else if (parentPort) {
  // Node / Electron worker_threads.
  const port = parentPort;
  port.on("message", async (request: ChunkRequest) => port.postMessage(await handle(request)));
}
