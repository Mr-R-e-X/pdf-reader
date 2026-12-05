import pino, { type Logger } from "pino";
import pretty, { type MessageFormatFunc } from "pino-pretty";
import { env } from "./env.ts";

/**
 * The server's one logger. Production (and anything not "development") writes
 * newline-delimited JSON on stdout for the log collector:
 *   {"level":"info","time":"2026-12-05T10:00:00.000Z","service":"pdf-reader-api",
 *    "env":"production","msg":"…", …fields}
 * Development prints the same records as readable, colored lines. Set
 * LOG_FORMAT=json to see the production output locally.
 */
const prettyOutput = env.NODE_ENV === "development" && env.LOG_FORMAT !== "json";

export const logger: Logger = pino(
  {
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
  },
  prettyOutput ? developmentStream() : undefined,
);

/**
 * "12:04:05.123 INFO  GET /api/documents → 200 12.3 ms" for requests,
 * "12:04:05.456 INFO  [email] email sent" for the rest, with any extra fields
 * indented underneath. Synchronous, so lines never interleave or get lost on exit.
 */
function developmentStream() {
  const formatMessage: MessageFormatFunc = (log, messageKey, _level, { colors }) => {
    const component = typeof log.component === "string" ? colors.dim(`[${log.component}] `) : "";
    const req = log.req as { method?: string; path?: string } | undefined;
    const res = log.res as { status?: number } | undefined;
    if (req?.method && res?.status) {
      const status = res.status;
      const paint = status >= 500 ? colors.red : status >= 400 ? colors.yellow : colors.green;
      const time =
        typeof log.responseTimeMs === "number" ? colors.dim(` ${log.responseTimeMs} ms`) : "";
      return `${component}${colors.bold(req.method)} ${req.path} ${colors.dim("→")} ${paint(String(status))}${time}`;
    }
    return `${component}${String(log[messageKey] ?? "")}`;
  };

  return pretty({
    sync: true,
    colorize: true,
    translateTime: "SYS:HH:MM:ss.l",
    messageFormat: formatMessage,
    // Shown in the line itself, or only useful in production.
    ignore: "pid,hostname,service,env,component,req,res,responseTimeMs,reqId",
    singleLine: false,
  });
}

/** A logger for one part of the server, e.g. `childLogger("workflow")`. */
export function childLogger(component: string, fields: Record<string, unknown> = {}) {
  return logger.child({ component, ...fields });
}
