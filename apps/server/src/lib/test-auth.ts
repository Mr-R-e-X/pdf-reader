// Auth for integration tests. `bun test` runs every file in one process with
// one module registry, so the mock reads users from a shared registry and
// each file adds its own users instead of replacing the mock.
import { mock } from "bun:test";

type TestUser = { id: string; name: string; email: string };

const users = new Map<string, TestUser>();
/** Member emails the app asked to send (instead of starting the workflow). */
export const sentEmails: Array<{ kind: string; to: string; invitedBy: string }> = [];

mock.module("../email/dispatch.ts", () => ({
  queueMemberEmail: async (kind: string, to: string, invitedBy: string) => {
    sentEmails.push({ kind, to, invitedBy });
    return "queued";
  },
}));

/** Users to put on the allowlist before their first request. */
const pendingAllow = new Set<string>();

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

/**
 * Fresh users (unique per run) that can sign in with `x-test-user`. They're
 * on the allowlist; see `outsiders` for users who aren't.
 */
export function testUsers<const Names extends readonly string[]>(...names: Names) {
  return makeUsers(names, true);
}

/** Signed-in users who aren't on the allowlist. */
export function outsiders<const Names extends readonly string[]>(...names: Names) {
  return makeUsers(names, false);
}

function makeUsers<const Names extends readonly string[]>(names: Names, allowed: boolean) {
  const run = crypto.randomUUID().slice(0, 8);
  const created = names.map((name) => {
    const user = { id: `test-${name}-${run}`, name, email: `${name}-${run}@test.local` };
    users.set(user.id, user);
    if (allowed) pendingAllow.add(user.email);
    return user;
  });
  return created as { [K in keyof Names]: TestUser };
}

async function allowPendingUsers() {
  if (pendingAllow.size === 0) return;
  const emails = [...pendingAllow];
  pendingAllow.clear();
  const { db } = await import("#db/client");
  const { allowedEmails } = await import("#db/schema");
  await db
    .insert(allowedEmails)
    .values(emails.map((email) => ({ email })))
    .onConflictDoNothing();
}

/** A request to the app as `as` (or signed out); JSON bodies get a content type. */
export async function request(path: string, as: TestUser | null, init: RequestInit = {}) {
  const { app } = await import("../app.ts");
  await allowPendingUsers();
  const headers = new Headers(init.headers);
  if (as) headers.set("x-test-user", as.id);
  // Multipart (FormData) bodies set their own boundary content type.
  if (typeof init.body === "string") headers.set("content-type", "application/json");
  return app.request(path, { ...init, headers });
}

/**
 * Signs in as the configured admin (no `user` row is created, since the real
 * admin may already have one). The email is upper-cased to prove matching
 * ignores case.
 */
export async function testAdmin(): Promise<TestUser> {
  const { env } = await import("./env.ts");
  const admin = {
    id: `test-admin-${crypto.randomUUID().slice(0, 8)}`,
    name: "Admin",
    email: env.ADMIN_EMAIL.toUpperCase(),
  };
  users.set(admin.id, admin);
  return admin;
}

/** Clean-up for `afterAll`: take test users back off the allowlist. */
export async function forgetAllowed(list: TestUser[]) {
  const { db } = await import("#db/client");
  const { allowedEmails } = await import("#db/schema");
  const { inArray } = await import("drizzle-orm");
  await db.delete(allowedEmails).where(
    inArray(
      allowedEmails.email,
      list.map((u) => u.email.toLowerCase()),
    ),
  );
}
