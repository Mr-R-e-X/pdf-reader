import { zValidator } from "@hono/zod-validator";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import { accessRequests, allowedEmails, documents, highlights, session, user } from "#db/schema";
import { isAdminEmail, limitsOf, normalizeEmail } from "../access/utils.ts";
import { requireAdmin, type AuthEnv } from "../auth/middleware.ts";
import { DEFAULT_LIMITS, LIMIT_CEILING } from "../documents/limits.ts";
import { rateLimit } from "../rate-limit/middleware.ts";
import { POLICIES } from "../rate-limit/policies.ts";
import { queueMemberEmail } from "../email/dispatch.ts";
import { env } from "../lib/env.ts";

const role = z.enum(["admin", "member"]);
/** A member's own limit, or null to follow the default. */
const sizeLimit = z.number().int().min(1).max(LIMIT_CEILING.maxPdfSizeMb).nullable();
const pageLimit = z.number().int().min(1).max(LIMIT_CEILING.maxPdfPages).nullable();
const memberChanges = z
  .object({
    role: role.optional(),
    maxPdfSizeMb: sizeLimit.optional(),
    maxPdfPages: pageLimit.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, "Nothing to change.");
const emailParam = z.object({ email: z.string().min(1) });
const idParam = z.object({ id: z.uuid() });

/**
 * Last time this user used a session (sessions refresh as they're used). The
 * user table is named explicitly: single-table queries drop column qualifiers,
 * and a bare "id" would resolve to the session's own id.
 */
const lastSeenAt =
  sql<Date | null>`(select max(${session.updatedAt}) from ${session} where ${session.userId} = "user"."id")`.mapWith(
    session.updatedAt,
  );

/** What deleting the account would remove (0 for invites nobody has used yet). */
const documentCount =
  sql<number>`coalesce((select count(*) from ${documents} where ${documents.userId} = "user"."id"), 0)`.mapWith(
    Number,
  );
const highlightCount =
  sql<number>`coalesce((select count(*) from ${highlights} where ${highlights.userId} = "user"."id"), 0)`.mapWith(
    Number,
  );

/**
 * Removing a member: "revoke" only takes them off the allowlist (their account
 * and library stay, so a re-invite picks up where they left off); "delete"
 * also deletes their account, which cascades to every document, highlight,
 * bookmark and reading session they own.
 */
const removeQuery = z.object({ mode: z.enum(["revoke", "delete"]).default("revoke") });

/** Mounted at `/api/admin`: members and access requests, for the admin only. */
export const adminRouter = new Hono<AuthEnv>()
  .use(requireAdmin)
  .get("/members", async function listMembers(c) {
    const rows = await db
      .select({
        email: allowedEmails.email,
        role: allowedEmails.role,
        createdAt: allowedEmails.createdAt,
        name: user.name,
        image: user.image,
        lastSeenAt,
        documentCount,
        highlightCount,
        maxPdfSizeMb: allowedEmails.maxPdfSizeMb,
        maxPdfPages: allowedEmails.maxPdfPages,
      })
      .from(allowedEmails)
      .leftJoin(user, eq(sql`lower(${user.email})`, allowedEmails.email))
      .where(ne(allowedEmails.email, env.ADMIN_EMAIL))
      .orderBy(asc(allowedEmails.createdAt));

    const [admin] = await db
      .select({ name: user.name, image: user.image, createdAt: user.createdAt, lastSeenAt })
      .from(user)
      .where(eq(sql`lower(${user.email})`, env.ADMIN_EMAIL))
      .limit(1);

    const members = [
      {
        email: env.ADMIN_EMAIL,
        role: "admin" as const,
        createdAt: admin?.createdAt ?? null,
        name: admin?.name ?? null,
        image: admin?.image ?? null,
        lastSeenAt: admin?.lastSeenAt ?? null,
        documentCount: 0,
        highlightCount: 0,
        maxPdfSizeMb: null,
        maxPdfPages: null,
        // The admin isn't limited beyond what the server allows.
        limits: LIMIT_CEILING,
        owner: true,
      },
      ...rows.map((row) => ({ ...row, limits: limitsOf(row), owner: false })),
    ];
    return c.json({ members, defaults: DEFAULT_LIMITS, ceiling: LIMIT_CEILING });
  })
  .post(
    "/members",
    rateLimit(POLICIES.invite),
    zValidator("json", z.object({ email: z.email(), role: role.optional() })),
    async function inviteMember(c) {
      const body = c.req.valid("json");
      const email = normalizeEmail(body.email);
      if (isAdminEmail(email)) return c.json({ error: "That's the admin account." }, 409);

      const [created] = await db
        .insert(allowedEmails)
        .values({ email, role: body.role ?? "member", addedBy: c.var.user.email })
        .onConflictDoNothing()
        .returning();
      if (!created) return c.json({ error: "Already a member." }, 409);

      // Inviting someone who already asked answers their request too.
      await db
        .update(accessRequests)
        .set({ status: "approved", decidedAt: new Date() })
        .where(
          and(eq(sql`lower(${accessRequests.email})`, email), eq(accessRequests.status, "pending")),
        );
      const sent = await queueMemberEmail("invited", created.email, inviter(c.var.user));
      audit(c.var, "member invited", { email, role: created.role, emailDelivery: sent });
      return c.json({ member: created, email: sent }, 201);
    },
  )
  .patch(
    "/members/:email",
    zValidator("param", emailParam),
    zValidator("json", memberChanges),
    async function updateMember(c) {
      const email = normalizeEmail(c.req.valid("param").email);
      if (isAdminEmail(email)) return c.json({ error: "The admin can't be changed." }, 409);
      const [updated] = await db
        .update(allowedEmails)
        .set(c.req.valid("json"))
        .where(eq(allowedEmails.email, email))
        .returning();
      if (!updated) return c.json({ error: "Not a member." }, 404);
      audit(c.var, "member updated", { email, changes: c.req.valid("json") });
      return c.json({ member: updated });
    },
  )
  .delete(
    "/members/:email",
    zValidator("param", emailParam),
    zValidator("query", removeQuery),
    async function removeMember(c) {
      const email = normalizeEmail(c.req.valid("param").email);
      const { mode } = c.req.valid("query");
      if (isAdminEmail(email)) return c.json({ error: "The admin can't be removed." }, 409);

      const result = await db.transaction(async (tx) => {
        const [removed] = await tx
          .delete(allowedEmails)
          .where(eq(allowedEmails.email, email))
          .returning({ email: allowedEmails.email });
        if (!removed) return null;
        if (mode === "revoke") return { email, mode, deletedAccount: false };

        const deleted = await tx
          .delete(user)
          .where(eq(sql`lower(${user.email})`, email))
          .returning({ id: user.id });
        return { email, mode, deletedAccount: deleted.length > 0 };
      });
      if (!result) return c.json({ error: "Not a member." }, 404);
      audit(c.var, "member removed", result);
      return c.json(result);
    },
  )
  .get(
    "/requests",
    zValidator(
      "query",
      z.object({ status: z.enum(["pending", "approved", "denied"]).default("pending") }),
    ),
    async function listRequests(c) {
      const requests = await db
        .select({
          id: accessRequests.id,
          email: accessRequests.email,
          name: accessRequests.name,
          image: user.image,
          message: accessRequests.message,
          status: accessRequests.status,
          createdAt: accessRequests.createdAt,
          decidedAt: accessRequests.decidedAt,
        })
        .from(accessRequests)
        .innerJoin(user, eq(user.id, accessRequests.userId))
        .where(eq(accessRequests.status, c.req.valid("query").status))
        .orderBy(desc(accessRequests.createdAt));
      return c.json({ requests });
    },
  )
  .post("/requests/:id/approve", zValidator("param", idParam), async function approve(c) {
    const { id } = c.req.valid("param");
    const approved = await db.transaction(async (tx) => {
      const [request] = await tx
        .update(accessRequests)
        .set({ status: "approved", decidedAt: new Date() })
        .where(eq(accessRequests.id, id))
        .returning({ email: accessRequests.email });
      if (!request) return null;
      await tx
        .insert(allowedEmails)
        .values({ email: normalizeEmail(request.email), addedBy: c.var.user.email })
        .onConflictDoNothing();
      return request;
    });
    if (!approved) return c.json({ error: "Request not found." }, 404);
    const email = await queueMemberEmail("approved", approved.email, inviter(c.var.user));
    audit(c.var, "access request approved", {
      requestId: id,
      email: approved.email,
      emailDelivery: email,
    });
    return c.json({ ok: true, email });
  })
  .post("/requests/:id/deny", zValidator("param", idParam), async function deny(c) {
    const { id } = c.req.valid("param");
    const [denied] = await db
      .update(accessRequests)
      .set({ status: "denied", decidedAt: new Date() })
      .where(eq(accessRequests.id, id))
      .returning({ id: accessRequests.id, email: accessRequests.email });
    if (!denied) return c.json({ error: "Request not found." }, 404);
    audit(c.var, "access request denied", { requestId: id, email: denied.email });
    return c.json({ ok: true });
  });

/** How the admin is named in emails: their Google name, else their address. */
function inviter(user: { name: string; email: string }) {
  return user.name.trim() || user.email;
}

/**
 * Admin actions, marked `audit: true` so they can be filtered into an audit
 * trail (who changed whose access, and when).
 */
function audit(
  vars: { log: AuthEnv["Variables"]["log"]; user: { email: string } },
  msg: string,
  fields: Record<string, unknown>,
) {
  vars.log.info({ audit: true, actor: vars.user.email, ...fields }, msg);
}
