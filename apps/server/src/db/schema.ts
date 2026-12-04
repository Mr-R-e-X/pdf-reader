import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { ParsedPage } from "@pdf-reader/pdf-reader";

export * from "./auth-schema.ts";
export * from "../documents/schema.ts";

export const documents = pgTable("documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  filename: text("filename").notNull(),
  pageCount: integer("page_count").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const documentPages = pgTable("document_pages", {
  id: uuid("id").defaultRandom().primaryKey(),
  documentId: uuid("document_id")
    .notNull()
    .references(() => documents.id, { onDelete: "cascade" }),
  pageNumber: integer("page_number").notNull(),
  payload: jsonb("payload").$type<ParsedPage>().notNull(),
});

export type Document = typeof documents.$inferSelect;
export type DocumentPage = typeof documentPages.$inferSelect;
