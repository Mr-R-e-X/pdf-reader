// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { outsiders, request, testAdmin, testUsers } from "../lib/test-auth.ts";

const [member] = testUsers("member");
const [carol, dave, erin] = outsiders("carol", "dave", "erin");

const { db } = await import("#db/client");
const { allowedEmails, user } = await import("#db/schema");
const { inArray } = await import("drizzle-orm");

type Row = { id: string; email: string; message: string | null };

const everyone = [member, carol, dave, erin];

beforeAll(async () => {
  await db.insert(user).values(everyone);
});

afterAll(async () => {
  await db.delete(user).where(
    inArray(
      user.id,
      everyone.map((u) => u.id),
    ),
  );
  await db.delete(allowedEmails).where(
    inArray(
      allowedEmails.email,
      everyone.map((u) => u.email),
    ),
  );
});

describe("access gate", () => {
  test("signed-out requests are refused", async () => {
    expect((await request("/api/access/me", null)).status).toBe(401);
    expect((await request("/api/documents", null)).status).toBe(401);
  });

  test("an outsider can read their status but nothing else", async () => {
    const me = await request("/api/access/me", carol);
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      access: "none",
      request: null,
      user: { id: carol.id },
    });

    for (const path of ["/api/documents", "/api/stats/summary", "/api/highlights"]) {
      const res = await request(path, carol);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "access_required" });
    }
  });

  test("members and the admin get in", async () => {
    expect(await (await request("/api/access/me", member)).json()).toMatchObject({
      access: "member",
    });
    expect((await request("/api/documents", member)).status).toBe(200);

    const admin = await testAdmin();
    expect(await (await request("/api/access/me", admin)).json()).toMatchObject({
      access: "admin",
    });
    expect((await request("/api/documents", admin)).status).toBe(200);
  });

  test("a member can't send a request", async () => {
    const res = await request("/api/access/requests", member, { method: "POST", body: "{}" });
    expect(res.status).toBe(409);
  });

  test("requesting access is idempotent and keeps the latest note", async () => {
    const first = await request("/api/access/requests", dave, {
      method: "POST",
      body: JSON.stringify({ message: "Hi" }),
    });
    expect(first.status).toBe(201);
    const again = await request("/api/access/requests", dave, {
      method: "POST",
      body: JSON.stringify({ message: "Hello again" }),
    });
    expect(again.status).toBe(201);

    const me = await (await request("/api/access/me", dave)).json();
    expect(me).toMatchObject({ access: "none", request: { status: "pending" } });

    const admin = await testAdmin();
    const { requests } = (await (await request("/api/admin/requests", admin)).json()) as {
      requests: Row[];
    };
    const mine = requests.filter((r) => r.email === dave.email);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.message).toBe("Hello again");
  });

  test("notes longer than 500 characters are refused", async () => {
    const res = await request("/api/access/requests", erin, {
      method: "POST",
      body: JSON.stringify({ message: "x".repeat(501) }),
    });
    expect(res.status).toBe(400);
  });
});
