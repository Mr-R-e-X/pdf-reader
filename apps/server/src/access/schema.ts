import { integer, pgEnum, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { user } from "../db/auth-schema.ts";

export const memberRole = pgEnum("member_role", ["admin", "member"]);
export const accessRequestStatus = pgEnum("access_request_status", [
  "pending",
  "approved",
  "denied",
]);

/**
 * Who may use the app, by (lowercased) email. Invites land here before the
 * person has ever signed in. The admin from `ADMIN_EMAIL` needs no row.
 */
export const allowedEmails = pgTable("allowed_emails", {
  email: text("email").primaryKey(),
  role: memberRole("role").notNull().default("member"),
  addedBy: text("added_by"),
  // Upload limits for this member; null = the defaults (see documents/limits.ts).
  maxPdfSizeMb: integer("max_pdf_size_mb"),
  maxPdfPages: integer("max_pdf_pages"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** One request per signed-in user who isn't allowed yet; re-opened when sent again. */
export const accessRequests = pgTable("access_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  name: text("name").notNull(),
  message: varchar("message", { length: 500 }),
  status: accessRequestStatus("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});
