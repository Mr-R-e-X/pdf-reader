import {
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ParsedPage, ReadingBlock, TextMark } from "@pdf-reader/pdf-reader";
import { user } from "./auth-schema.ts";

export * from "./auth-schema.ts";
export * from "../documents/schema.ts";
export * from "../documents/annotations/schema.ts";
export * from "../documents/sessions/schema.ts";
export * from "../access/schema.ts";

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Null only for documents uploaded before ownership existed; those are
    // never listed or readable.
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    pageCount: integer("page_count").notNull(),
    /** Library cover color chosen by the owner ("#rrggbb"); null = automatic. */
    coverColor: text("cover_color"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("documents_user_created_idx").on(table.userId, table.createdAt)],
);

export const documentPages = pgTable("document_pages", {
  id: uuid("id").defaultRandom().primaryKey(),
  documentId: uuid("document_id")
    .notNull()
    .references(() => documents.id, { onDelete: "cascade" }),
  pageNumber: integer("page_number").notNull(),
  payload: jsonb("payload").$type<ParsedPage>().notNull(),
});

/** Reading-ordered text of a document (see `assembleBlocks`). Immutable. */
export const documentBlocks = pgTable(
  "document_blocks",
  {
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    kind: text("kind").$type<ReadingBlock["kind"]>().notNull(),
    level: integer("level").$type<ReadingBlock["level"]>(),
    text: text("text").notNull(),
    /** Bold/italic/code ranges within `text`. */
    marks: jsonb("marks").$type<TextMark[]>(),
    pageStart: integer("page_start").notNull(),
    pageEnd: integer("page_end").notNull(),
  },
  (table) => [uniqueIndex("document_blocks_document_seq_idx").on(table.documentId, table.seq)],
);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** PNG of each figure block (keyed by the block's seq). */
export const documentFigures = pgTable(
  "document_figures",
  {
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    png: bytea("png").notNull(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.seq] })],
);

/** First page as a small JPEG, for library covers. Absent for documents uploaded before covers existed. */
export const documentThumbnails = pgTable("document_thumbnails", {
  documentId: uuid("document_id")
    .primaryKey()
    .references(() => documents.id, { onDelete: "cascade" }),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  jpeg: bytea("jpeg").notNull(),
});

export type Document = typeof documents.$inferSelect;
export type DocumentPage = typeof documentPages.$inferSelect;
