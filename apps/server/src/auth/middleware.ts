import type { Context, MiddlewareHandler } from "hono";
import { accessFor, type Access } from "../access/utils.ts";
import type { UploadLimits } from "../documents/limits.ts";
import type { RequestEnv } from "../lib/request-logger.ts";
import { check } from "../rate-limit/middleware.ts";
import { POLICIES } from "../rate-limit/policies.ts";
import { auth } from "../lib/auth.ts";

export type AuthUser = { id: string; name: string; email: string };

/**
 * Hono env for signed-in routes: `c.var.user` is the user, `c.var.access`
 * what they may do, `c.var.limits` how large a PDF they may add.
 */
export type AuthEnv = {
  Variables: RequestEnv["Variables"] & { user: AuthUser; access: Access; limits: UploadLimits };
};

/** Sets `user` and `access`, or returns the error response for a signed-out request. */
async function loadSession(c: Context<AuthEnv>) {
  if (!auth) return c.json({ error: "Sign-in is unavailable right now." }, 503);

  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Sign in to continue." }, 401);

  const { id, name, email } = session.user;
  c.set("user", { id, name, email });
  const { access, limits } = await accessFor(email);
  c.set("access", access);
  c.set("limits", limits);
  return null;
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Signed in, allowed or not. Only the access routes (status, request) use this. */
export const requireSession: MiddlewareHandler<AuthEnv> = async function requireSession(c, next) {
  const failed = await loadSession(c);
  if (failed) return failed;
  return next();
};

/**
 * Signed in and on the allowlist. Checked on every request, so removing a
 * member locks them out on their next call.
 */
export const requireAuth: MiddlewareHandler<AuthEnv> = async function requireAuth(c, next) {
  const failed = await loadSession(c);
  if (failed) return failed;
  if (c.var.access === "none") {
    return c.json({ error: "You don't have access yet.", code: "access_required" }, 403);
  }
  // Every change, on every API, counts against the member's write limit.
  if (!READ_METHODS.has(c.req.method)) {
    const refused = await check(c, POLICIES.write, "user");
    if (refused) return refused;
  }
  return next();
};

/** Only the admin from `ADMIN_EMAIL`. */
export const requireAdmin: MiddlewareHandler<AuthEnv> = async function requireAdmin(c, next) {
  const failed = await loadSession(c);
  if (failed) return failed;
  if (c.var.access !== "admin") return c.json({ error: "Admins only." }, 403);
  return next();
};
