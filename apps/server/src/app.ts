import { Hono } from "hono";
import { cors } from "hono/cors";
import { sql } from "drizzle-orm";
import { accessRouter } from "./access/router.ts";
import { adminRouter } from "./admin/router.ts";
import { authRouter } from "./auth/router.ts";
import { db } from "#db/client";
import { documentsRouter } from "./documents/router.ts";
import { highlightsRouter } from "./highlights/router.ts";
import { appOrigin } from "./lib/env.ts";
import { handleError, requestLogger, type RequestEnv } from "./lib/request-logger.ts";
import { statsRouter } from "./stats/router.ts";

// The request logger comes first so it also sees the auth routes.
const app = new Hono<RequestEnv>().use(requestLogger).route("/api/auth", authRouter);
app.onError(handleError);

app.use(
  "*",
  cors({
    origin: (origin) => {
      if (!origin) return "*";
      const allowed =
        origin === appOrigin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
      return allowed ? origin : null;
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"],
    exposeHeaders: [
      "x-request-id",
      "Retry-After",
      "RateLimit-Limit",
      "RateLimit-Remaining",
      "RateLimit-Reset",
    ],
    // Session cookies: document routes require a signed-in user.
    credentials: true,
  }),
);

app.get("/health", async (c) => {
  await db.execute(sql`select 1`);
  return c.json({ ok: true });
});

app.route("/api/documents", documentsRouter);
app.route("/api/stats", statsRouter);
app.route("/api/highlights", highlightsRouter);
app.route("/api/access", accessRouter);
app.route("/api/admin", adminRouter);

export { app };
