// Auth for integration tests. `bun test` runs every file in one process with
// one module registry, so the mock reads users from a shared registry and
// each file adds its own users instead of replacing the mock.
import { mock } from "bun:test";

type TestUser = { id: string; name: string; email: string };

const users = new Map<string, TestUser>();

mock.module("./auth.ts", () => ({
  auth: {
    api: {
      // Sign in by header: `x-test-user: <id>` (no header → signed out).
      getSession: async ({ headers }: { headers: Headers }) => {
        const user = users.get(headers.get("x-test-user") ?? "");
        return user ? { user, session: {} } : null;
      },
    },
  },
}));

/** Fresh users (unique per run) that can sign in with `x-test-user`. */
export function testUsers<const Names extends readonly string[]>(...names: Names) {
  const run = crypto.randomUUID().slice(0, 8);
  const created = names.map((name) => {
    const user = { id: `test-${name}-${run}`, name, email: `${name}-${run}@test.local` };
    users.set(user.id, user);
    return user;
  });
  return created as { [K in keyof Names]: TestUser };
}

/** A request to the app as `as` (or signed out); JSON bodies get a content type. */
export async function request(path: string, as: TestUser | null, init: RequestInit = {}) {
  const { app } = await import("../app.ts");
  const headers = new Headers(init.headers);
  if (as) headers.set("x-test-user", as.id);
  // Multipart (FormData) bodies set their own boundary content type.
  if (typeof init.body === "string") headers.set("content-type", "application/json");
  return app.request(path, { ...init, headers });
}
