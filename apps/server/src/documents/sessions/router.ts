import { zValidator } from "@hono/zod-validator";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import type { AuthEnv } from "../../auth/middleware.ts";
import { requireOwnedDocument } from "../utils.ts";
import { readingSessions } from "./schema.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Slack on top of wall-clock time for heartbeat timing and clock skew. */
const ELAPSED_SLACK_SECONDS = 60;

/** Mounted at `/api/documents/:id/sessions` behind `requireAuth`. */
export const sessionsRouter = new Hono<AuthEnv>().use("*", requireOwnedDocument).put(
  "/:sessionId",
  zValidator("param", z.object({ id: z.uuid(), sessionId: z.uuid() })),
  zValidator(
    "json",
    z.object({
      startedAt: z.iso.datetime({ offset: true }),
      activeSeconds: z.number().int().min(0).max(43_200),
      startSeq: z.number().int().min(0),
      endSeq: z.number().int().min(0),
      pagesRead: z.number().int().min(0).max(100_000),
      wordsRead: z.number().int().min(0).max(10_000_000),
    }),
  ),
  async function saveReadingSession(c) {
    const { id: documentId, sessionId } = c.req.valid("param");
    const body = c.req.valid("json");
    const userId = c.var.user.id;

    // Totals are cumulative, so a retried or reordered heartbeat never
    // lowers a counter; active time can't exceed the time since the start.
    const now = new Date();
    const startedAt = new Date(
      Math.min(now.getTime(), Math.max(now.getTime() - DAY_MS, Date.parse(body.startedAt))),
    );
    const elapsed = Math.floor((now.getTime() - startedAt.getTime()) / 1000);
    const activeSeconds = Math.min(body.activeSeconds, elapsed + ELAPSED_SLACK_SECONDS);

    const saved = await db
      .insert(readingSessions)
      .values({
        id: sessionId,
        userId,
        documentId,
        startedAt,
        lastActiveAt: now,
        activeSeconds,
        startSeq: body.startSeq,
        endSeq: Math.max(body.startSeq, body.endSeq),
        pagesRead: body.pagesRead,
        wordsRead: body.wordsRead,
      })
      .onConflictDoUpdate({
        target: readingSessions.id,
        set: {
          lastActiveAt: now,
          activeSeconds: sql`least(
            greatest(reading_sessions.active_seconds, excluded.active_seconds),
            floor(extract(epoch from excluded.last_active_at - reading_sessions.started_at))::int
              + ${ELAPSED_SLACK_SECONDS}
          )`,
          endSeq: sql`greatest(reading_sessions.end_seq, excluded.end_seq)`,
          pagesRead: sql`greatest(reading_sessions.pages_read, excluded.pages_read)`,
          wordsRead: sql`greatest(reading_sessions.words_read, excluded.words_read)`,
        },
        // Someone else's session id (or one from another document) is not
        // touched and reads as missing.
        setWhere: and(
          eq(readingSessions.userId, userId),
          eq(readingSessions.documentId, documentId),
        ),
      })
      .returning({ id: readingSessions.id });

    if (saved.length === 0) return c.json({ error: "Not found" }, 404);
    return c.body(null, 204);
  },
);
