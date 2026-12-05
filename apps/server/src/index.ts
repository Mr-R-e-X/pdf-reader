import { app } from "./app.ts";
import { shutdownPool } from "@pdf-reader/pdf-reader";
import { queryClient } from "#db/client";
import { dispatchPdfUploads } from "./documents/dispatcher.ts";
import { LIMIT_CEILING, MIB } from "./documents/limits.ts";
import { env, mailEnabled } from "./lib/env.ts";
import { childLogger } from "./lib/logger.ts";

const log = childLogger("server");
import { rateLimitBackend, redis } from "./rate-limit/middleware.ts";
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

log.info(
  {
    port: server.port,
    mail: mailEnabled ? "enabled" : "disabled",
    rateLimits: rateLimitBackend,
    nodeEnv: env.NODE_ENV,
  },
  "API listening",
);

// Last-resort reporting: anything unhandled is logged before Bun decides what to do.
process.on("unhandledRejection", (reason) => log.error({ err: reason }, "unhandled rejection"));
process.on("uncaughtException", (error) => log.fatal({ err: error }, "uncaught exception"));

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

async function shutdown(signal: NodeJS.Signals) {
  if (dispatcher.signal.aborted) return;
  log.info({ signal }, "shutting down");
  dispatcher.abort();
  try {
    await dispatching;
    await world.close?.();
  } finally {
    await server.stop();
    shutdownPool();
    await queryClient.end();
    await redis?.close().catch(() => undefined);
    log.info("shutdown complete");
  }
}
