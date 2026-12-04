import { sql } from "drizzle-orm";
import { customType, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const documentUploads = pgTable(
  "document_uploads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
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
