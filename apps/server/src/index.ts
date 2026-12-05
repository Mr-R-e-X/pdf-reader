import { app } from "./app.ts";
import { shutdownPool } from "@pdf-reader/pdf-reader";
import { queryClient } from "#db/client";
import { dispatchPdfUploads } from "./documents/dispatcher.ts";
import { LIMIT_CEILING, MIB } from "./documents/limits.ts";
import { env } from "./lib/env.ts";
import { startWorkflowRuntime } from "./workflow/runtime.ts";

const world = await startWorkflowRuntime(
  new URL("../.well-known/workflow/v1/flow.mjs", import.meta.url),
);
const dispatcher = new AbortController();
const dispatching = dispatchPdfUploads(dispatcher.signal);
const server = Bun.serve({
  port: env.PORT,
  fetch: app.fetch,
  // Bun's default (128 MB) is below the largest upload limit the admin can grant.
  maxRequestBodySize: (LIMIT_CEILING.maxPdfSizeMb + 1) * MIB,
});

console.log(`API listening on http://localhost:${server.port}`);

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

async function shutdown() {
  if (dispatcher.signal.aborted) return;
  dispatcher.abort();
  try {
    await dispatching;
    await world.close?.();
  } finally {
    await server.stop();
    shutdownPool();
    await queryClient.end();
  }
}
