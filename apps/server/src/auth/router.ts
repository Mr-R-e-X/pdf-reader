import { Hono } from "hono";
import { cors } from "hono/cors";
import { auth } from "../lib/auth.ts";
import { appOrigin } from "../lib/env.ts";

export const authRouter = new Hono()
  .use(
    "*",
    cors({
      origin: appOrigin,
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type"],
      credentials: true,
    }),
  )
  .on(["GET", "POST"], "/*", function handleAuth(c) {
    if (!auth) {
      return c.json({ message: "Google sign-in is unavailable right now." }, 503);
    }

    return auth.handler(c.req.raw);
  });
