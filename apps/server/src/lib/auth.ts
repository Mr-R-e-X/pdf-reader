import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "#db/client";
import { appOrigin, env } from "./env.ts";
import { childLogger } from "./logger.ts";

const log = childLogger("auth");

const { BETTER_AUTH_SECRET, BETTER_AUTH_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, PORT } = env;

export const auth =
  BETTER_AUTH_SECRET && GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
    ? betterAuth({
        appName: "PDF Reader",
        baseURL: BETTER_AUTH_URL ? undefined : `http://localhost:${PORT}`,
        database: drizzleAdapter(db, { provider: "pg", transaction: true }),
        trustedOrigins: [appOrigin],
        onAPIError: { errorURL: new URL("/login", appOrigin).href },
        emailAndPassword: { enabled: false },
        // Account and sign-in events (the request log can't see who signed in).
        databaseHooks: {
          user: {
            create: {
              after: async (user) =>
                log.info({ userId: user.id, email: user.email }, "user created"),
            },
          },
          session: {
            create: {
              after: async (session) => log.info({ userId: session.userId }, "user signed in"),
            },
            delete: {
              after: async (session) => log.info({ userId: session.userId }, "user signed out"),
            },
          },
        },
        socialProviders: {
          google: {
            clientId: GOOGLE_CLIENT_ID,
            clientSecret: GOOGLE_CLIENT_SECRET,
          },
        },
      })
    : null;
