import { eq } from "drizzle-orm";
import { db } from "#db/client";
import { accessRequests, allowedEmails } from "#db/schema";
import { DEFAULT_LIMITS, LIMIT_CEILING, type UploadLimits } from "../documents/limits.ts";
import { env } from "../lib/env.ts";

export type Access = "admin" | "member" | "none";

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isAdminEmail(email: string) {
  return normalizeEmail(email) === env.ADMIN_EMAIL;
}

/**
 * What this email may do, and how large a PDF they may add. The configured
 * admin always gets in, with the ceiling; others need a row, whose limits
 * fall back to the defaults.
 */
export async function accessFor(email: string): Promise<{ access: Access; limits: UploadLimits }> {
  if (isAdminEmail(email)) return { access: "admin", limits: LIMIT_CEILING };
  const [row] = await db
    .select({
      role: allowedEmails.role,
      maxPdfSizeMb: allowedEmails.maxPdfSizeMb,
      maxPdfPages: allowedEmails.maxPdfPages,
    })
    .from(allowedEmails)
    .where(eq(allowedEmails.email, normalizeEmail(email)))
    .limit(1);
  if (!row) return { access: "none", limits: DEFAULT_LIMITS };
  return { access: row.role, limits: limitsOf(row) };
}

/** A member's effective limits: their own where set, otherwise the defaults. */
export function limitsOf(row: { maxPdfSizeMb: number | null; maxPdfPages: number | null }) {
  return {
    maxPdfSizeMb: row.maxPdfSizeMb ?? DEFAULT_LIMITS.maxPdfSizeMb,
    maxPdfPages: row.maxPdfPages ?? DEFAULT_LIMITS.maxPdfPages,
  };
}

/** The user's access request, if they've sent one. */
export async function requestFor(userId: string) {
  const [row] = await db
    .select({ status: accessRequests.status, createdAt: accessRequests.createdAt })
    .from(accessRequests)
    .where(eq(accessRequests.userId, userId))
    .limit(1);
  return row ?? null;
}
