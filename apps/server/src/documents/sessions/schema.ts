import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "../../db/auth-schema.ts";
import { documents } from "../../db/schema.ts";

/**
 * One stretch of reading, fed by client heartbeats. The id comes from the
 * client so a retried heartbeat updates the same row. The document link is
 * nulled (not cascaded) on delete so reading history and stats survive.
 */
export const readingSessions = pgTable(
  "reading_sessions",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull(),
    activeSeconds: integer("active_seconds").notNull().default(0),
    /** First and furthest block (`document_blocks.seq`) seen in the session. */
    startSeq: integer("start_seq").notNull(),
    endSeq: integer("end_seq").notNull(),
    pagesRead: integer("pages_read").notNull().default(0),
    wordsRead: integer("words_read").notNull().default(0),
  },
  (table) => [index("reading_sessions_user_started_idx").on(table.userId, table.startedAt)],
);
