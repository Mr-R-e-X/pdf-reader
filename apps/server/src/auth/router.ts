import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth } from "../lib/auth.ts";
import { appOrigin } from "../lib/env.ts";
import type { RequestEnv } from "../lib/request-logger.ts";
import { check } from "../rate-limit/middleware.ts";
import { POLICIES } from "../rate-limit/policies.ts";

// Starting sign-in and finishing it; session reads (get-session) stay unlimited.
const SIGN_IN_PATH = /\/(sign-in|callback)\//;

export const authRouter = new Hono<RequestEnv>()
  .use(
    "*",
    cors({
      origin: appOrigin,
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type"],
      credentials: true,
    }),
  )
  .on(["GET", "POST"], "/*", async function handleAuth(c) {
    if (SIGN_IN_PATH.test(c.req.path)) {
      const refused = await check(c, POLICIES.signIn, "ip");
      // The OAuth callback is a page load, not a fetch: send them back to sign-in.
      if (refused && c.req.method === "GET") {
        return c.redirect(new URL("/login?error=rate_limited", appOrigin).href);
      }
      if (refused) return refused;
    }
    if (!auth) {
      return c.json({ message: "Google sign-in is unavailable right now." }, 503);
    }

    return auth.handler(c.req.raw);
  });
