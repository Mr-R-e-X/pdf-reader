import pino, { type Logger } from "pino";
import { env } from "./env.ts";

/**
 * The server's one logger: newline-delimited JSON on stdout, identical in
 * every environment so what you see locally is what production ships to the
 * log collector. For reading locally, pipe it: `bun run dev | bunx pino-pretty`.
 *
 * Shape of every line:
 *   {"level":"info","time":"2026-12-05T10:00:00.000Z","service":"pdf-reader-api",
 *    "env":"production","msg":"…", …fields}
 */
export const logger: Logger = pino({
  level: env.LOG_LEVEL ?? (env.NODE_ENV === "test" ? "silent" : "info"),
  base: { service: "pdf-reader-api", env: env.NODE_ENV },
  // Level names ("info") instead of numbers (30), ISO timestamps: what log
  // tooling (Loki, Datadog, CloudWatch) indexes without extra parsing.
  formatters: { level: (label) => ({ level: label }) },
  timestamp: pino.stdTimeFunctions.isoTime,
  messageKey: "msg",
  errorKey: "err",
  serializers: { err: pino.stdSerializers.err },
  // Never write credentials, even if a header object is logged by mistake.
  redact: {
    paths: [
      "req.headers.cookie",
      "req.headers.authorization",
      'req.headers["set-cookie"]',
      "*.password",
      "*.pass",
      "*.token",
    ],
    censor: "[redacted]",
  },
});

/** A logger for one part of the server, e.g. `childLogger("workflow")`. */
export function childLogger(component: string, fields: Record<string, unknown> = {}) {
  return logger.child({ component, ...fields });
}
