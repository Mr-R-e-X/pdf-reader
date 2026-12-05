import type { ErrorHandler, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "pino";
import { logger } from "./logger.ts";

/** Hono variables every request has: its id and a logger already tagged with it. */
export type RequestEnv = {
  Variables: { requestId: string; log: Logger; error?: unknown; user?: { id: string } };
};

// Accept a caller's id (a proxy or load balancer) when it looks like one.
const INCOMING_ID = /^[\w.:-]{8,128}$/;

/**
 * One structured line per request when it finishes:
 *   {"msg":"request completed","reqId":"…","req":{"method":"GET","path":"/api/documents"},
 *    "res":{"status":200},"responseTimeMs":12.3,"userId":"…"}
 * 5xx log at error (with the error), 4xx at warn, the rest at info; health
 * checks at debug so they don't drown everything else. Paths are logged
 * without query strings (OAuth callbacks carry codes there).
 */
export const requestLogger: MiddlewareHandler<RequestEnv> = async function requestLogger(c, next) {
  const started = performance.now();
  const incoming = c.req.header("x-request-id");
  const requestId = incoming && INCOMING_ID.test(incoming) ? incoming : crypto.randomUUID();
  const log = logger.child({ reqId: requestId });
  c.set("requestId", requestId);
  c.set("log", log);

  await next();

  c.header("x-request-id", requestId);
  const status = c.res.status;
  const path = c.req.path;
  const fields = {
    req: {
      method: c.req.method,
      path,
      // The matched route ("/api/documents/:id") groups requests in dashboards.
      route: c.req.routePath,
      userAgent: c.req.header("user-agent"),
      contentLength: Number(c.req.header("content-length")) || undefined,
    },
    res: { status },
    responseTimeMs: Math.round((performance.now() - started) * 10) / 10,
    userId: c.get("user")?.id,
    err: c.get("error"),
  };

  if (status >= 500) log.error(fields, "request failed");
  else if (path === "/health") log.debug(fields, "request completed");
  else if (status >= 400) log.warn(fields, "request completed");
  else log.info(fields, "request completed");
};

/**
 * Unhandled errors: the request line above logs the error (stack included);
 * the client gets a generic message with the request id to quote.
 */
export const handleError: ErrorHandler<RequestEnv> = function handleError(err, c) {
  if (err instanceof HTTPException && err.status < 500) return err.getResponse();
  c.set("error", err);
  return c.json(
    { error: "Something went wrong. Please try again.", requestId: c.get("requestId") },
    500,
  );
};
