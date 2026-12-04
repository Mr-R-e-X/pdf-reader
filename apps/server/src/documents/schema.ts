import { sql } from "drizzle-orm";
import { customType, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "../db/auth-schema.ts";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const documentUploads = pgTable(
  "document_uploads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Null only for uploads made before ownership existed.
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    pdf: bytea("pdf"),
    workflowRunId: text("workflow_run_id"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("document_uploads_pending_idx")
      .on(table.createdAt)
      .where(sql`${table.workflowRunId} is null`),
  ],
);
