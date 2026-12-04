import type { MiddlewareHandler } from "hono";
import { auth } from "../lib/auth.ts";

export type AuthUser = { id: string; name: string; email: string };

/** Hono env for routes behind `requireAuth`: `c.var.user` is the signed-in user. */
export type AuthEnv = { Variables: { user: AuthUser } };

export const requireAuth: MiddlewareHandler<AuthEnv> = async function requireAuth(c, next) {
  if (!auth) return c.json({ error: "Sign-in is unavailable right now." }, 503);

  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Sign in to continue." }, 401);

  const { id, name, email } = session.user;
  c.set("user", { id, name, email });
  return next();
};
