import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "#db/client";
import { accessRequests } from "#db/schema";
import { requireSession, type AuthEnv } from "../auth/middleware.ts";
import { rateLimit } from "../rate-limit/middleware.ts";
import { POLICIES } from "../rate-limit/policies.ts";
import { requestFor } from "./utils.ts";

/** Mounted at `/api/access`: works for any signed-in user, allowed or not. */
export const accessRouter = new Hono<AuthEnv>()
  .use(requireSession)
  .get("/me", async function getMyAccess(c) {
    const { user, access, limits } = c.var;
    const request = access === "none" ? await requestFor(user.id) : null;
    return c.json({ user, access, request, limits: access === "none" ? null : limits });
  })
  .post(
    "/requests",
    rateLimit(POLICIES.accessRequest),
    zValidator("json", z.object({ message: z.string().trim().max(500).optional() })),
    async function requestAccess(c) {
      const { user, access } = c.var;
      if (access !== "none") return c.json({ error: "You already have access." }, 409);

      const message = c.req.valid("json").message || null;
      const now = new Date();
      // Sending again re-opens a denied request (and refreshes the note).
      const [request] = await db
        .insert(accessRequests)
        .values({ userId: user.id, email: user.email, name: user.name, message, createdAt: now })
        .onConflictDoUpdate({
          target: accessRequests.userId,
          set: {
            email: user.email,
            name: user.name,
            message,
            status: "pending",
            createdAt: now,
            decidedAt: null,
          },
        })
        .returning({ status: accessRequests.status, createdAt: accessRequests.createdAt });
      c.var.log.info({ email: user.email, hasNote: Boolean(message) }, "access requested");
      return c.json({ request }, 201);
    },
  );
