// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  forgetAllowed,
  outsiders,
  request,
  sentEmails,
  testAdmin,
  testUsers,
} from "../lib/test-auth.ts";

const [member] = testUsers("member");
const [frank, grace, heidi] = outsiders("frank", "grace", "heidi");
const admin = await testAdmin();

const { db } = await import("#db/client");
const { allowedEmails, documents, user } = await import("#db/schema");
const { env } = await import("../lib/env.ts");
const { eq, inArray } = await import("drizzle-orm");

type Row = { id: string; email: string; message: string | null };

const everyone = [member, frank, grace, heidi];
const invitee = `invitee-${crypto.randomUUID().slice(0, 8)}@test.local`;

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
  await db
    .delete(allowedEmails)
    .where(inArray(allowedEmails.email, [...everyone.map((u) => u.email), invitee]));
});

function asAdmin(path: string, init: RequestInit = {}) {
  return request(`/api/admin${path}`, admin, init);
}

async function requestAccess(as: typeof frank) {
  await request("/api/access/requests", as, { method: "POST", body: "{}" });
  const { requests } = (await (await asAdmin("/requests")).json()) as { requests: Row[] };
  return requests.find((r) => r.email === as.email)!;
}

describe("admin routes", () => {
  test("are for the admin only", async () => {
    expect((await request("/api/admin/members", member)).status).toBe(403);
    expect((await request("/api/admin/requests", frank)).status).toBe(403);
    expect((await request("/api/admin/members", null)).status).toBe(401);
    expect((await asAdmin("/members")).status).toBe(200);
  });

  test("the admin is listed first and can't be removed or changed", async () => {
    const { members } = (await (await asAdmin("/members")).json()) as { members: Row[] };
    expect(members[0]).toMatchObject({ email: env.ADMIN_EMAIL, role: "admin", owner: true });
    expect(members.filter((m) => m.email === env.ADMIN_EMAIL)).toHaveLength(1);

    const upper = encodeURIComponent(env.ADMIN_EMAIL.toUpperCase());
    expect((await asAdmin(`/members/${upper}`, { method: "DELETE" })).status).toBe(409);
    expect(
      (
        await asAdmin(`/members/${upper}`, {
          method: "PATCH",
          body: JSON.stringify({ role: "member" }),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await asAdmin("/members", {
          method: "POST",
          body: JSON.stringify({ email: env.ADMIN_EMAIL }),
        })
      ).status,
    ).toBe(409);
  });

  test("approving a request lets the user in", async () => {
    const pending = await requestAccess(frank);
    expect((await request("/api/documents", frank)).status).toBe(403);

    const approve = await asAdmin(`/requests/${pending.id}/approve`, { method: "POST" });
    expect(approve.status).toBe(200);
    expect(await approve.json()).toMatchObject({ email: "queued" });
    expect(sentEmails).toContainEqual({ kind: "approved", to: frank.email, invitedBy: "Admin" });
    expect((await request("/api/documents", frank)).status).toBe(200);

    const { requests } = (await (await asAdmin("/requests")).json()) as { requests: Row[] };
    expect(requests.some((r) => r.email === frank.email)).toBe(false);
  });

  test("denying keeps them out, and they can ask again", async () => {
    const pending = await requestAccess(grace);
    expect((await asAdmin(`/requests/${pending.id}/deny`, { method: "POST" })).status).toBe(200);
    expect((await request("/api/documents", grace)).status).toBe(403);
    expect(await (await request("/api/access/me", grace)).json()).toMatchObject({
      request: { status: "denied" },
    });

    await request("/api/access/requests", grace, { method: "POST", body: "{}" });
    expect(await (await request("/api/access/me", grace)).json()).toMatchObject({
      request: { status: "pending" },
    });
  });

  test("an invite lets someone in without a request, matching case-insensitively", async () => {
    const res = await asAdmin("/members", {
      method: "POST",
      body: JSON.stringify({ email: heidi.email.toUpperCase() }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ email: "queued" });
    expect(sentEmails).toContainEqual({ kind: "invited", to: heidi.email, invitedBy: "Admin" });
    expect((await request("/api/documents", heidi)).status).toBe(200);

    const duplicate = await asAdmin("/members", {
      method: "POST",
      body: JSON.stringify({ email: heidi.email }),
    });
    expect(duplicate.status).toBe(409);

    // Invited before ever signing in: listed without a name.
    await asAdmin("/members", { method: "POST", body: JSON.stringify({ email: invitee }) });
    const { members } = (await (await asAdmin("/members")).json()) as { members: Row[] };
    expect(members.find((m) => m.email === invitee)).toMatchObject({
      name: null,
      role: "member",
    });
  });

  test("inviting someone with a pending request approves it", async () => {
    await requestAccess(grace);
    await asAdmin("/members", { method: "POST", body: JSON.stringify({ email: grace.email }) });
    expect(await (await request("/api/access/me", grace)).json()).toMatchObject({
      access: "member",
    });
    const { requests } = (await (await asAdmin("/requests")).json()) as { requests: Row[] };
    expect(requests.some((r) => r.email === grace.email)).toBe(false);
  });

  test("removing a member blocks them on their next request", async () => {
    expect((await request("/api/documents", heidi)).status).toBe(200);
    const res = await asAdmin(`/members/${encodeURIComponent(heidi.email)}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mode: "revoke", deletedAccount: false });
    // Revoking keeps the account (and so the library) for a later re-invite.
    expect(await db.select().from(user).where(eq(user.id, heidi.id))).toHaveLength(1);
    const after = await request("/api/documents", heidi);
    expect(after.status).toBe(403);
    expect(await after.json()).toMatchObject({ code: "access_required" });
    expect(
      (await asAdmin(`/members/${encodeURIComponent(heidi.email)}`, { method: "DELETE" })).status,
    ).toBe(404);
  });

  test("deleting a member removes their account and everything they own", async () => {
    const [ivan] = testUsers("ivan");
    await db.insert(user).values(ivan);
    const docId = crypto.randomUUID();
    await db
      .insert(documents)
      .values({ id: docId, userId: ivan.id, filename: "notes.pdf", pageCount: 1 });
    expect((await request("/api/documents", ivan)).status).toBe(200);

    const { members } = (await (await asAdmin("/members")).json()) as {
      members: Array<{ email: string; documentCount: number }>;
    };
    expect(members.find((m) => m.email === ivan.email)?.documentCount).toBe(1);

    const res = await asAdmin(`/members/${encodeURIComponent(ivan.email)}?mode=delete`, {
      method: "DELETE",
    });
    expect(await res.json()).toMatchObject({ mode: "delete", deletedAccount: true });
    expect(await db.select().from(user).where(eq(user.id, ivan.id))).toHaveLength(0);
    expect(await db.select().from(documents).where(eq(documents.id, docId))).toHaveLength(0);
    expect((await request("/api/documents", ivan)).status).toBe(403);
  });

  test("deleting an unused invite just removes it", async () => {
    const address = `unused-${crypto.randomUUID().slice(0, 8)}@test.local`;
    await asAdmin("/members", { method: "POST", body: JSON.stringify({ email: address }) });
    const res = await asAdmin(`/members/${encodeURIComponent(address)}?mode=delete`, {
      method: "DELETE",
    });
    expect(await res.json()).toMatchObject({ deletedAccount: false });
  });

  test("upload limits can be set per member, and are enforced", async () => {
    const [judy] = testUsers("judy");
    await db.insert(user).values(judy);
    const path = `/members/${encodeURIComponent(judy.email)}`;
    const limitsOf = async () =>
      ((await (await request("/api/access/me", judy)).json()) as { limits: unknown }).limits;

    expect(await limitsOf()).toEqual({ maxPdfSizeMb: 50, maxPdfPages: 1_500 });

    const { PDFDocument } = await import("pdf-lib");
    const pdf = await PDFDocument.create();
    for (let n = 0; n < 3; n++) pdf.addPage([612, 792]);
    const threePages = await pdf.save();
    const upload = () => {
      const form = new FormData();
      form.append("file", new File([threePages], "three.pdf", { type: "application/pdf" }));
      return request("/api/documents", judy, { method: "POST", body: form });
    };

    const lowered = await asAdmin(path, {
      method: "PATCH",
      body: JSON.stringify({ maxPdfPages: 2, maxPdfSizeMb: 5 }),
    });
    expect(lowered.status).toBe(200);
    expect(await limitsOf()).toEqual({ maxPdfSizeMb: 5, maxPdfPages: 2 });
    const refused = await upload();
    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({ error: "This PDF has 3 pages; the limit is 2." });

    // Back to the defaults: the same file is accepted.
    await asAdmin(path, { method: "PATCH", body: JSON.stringify({ maxPdfPages: null }) });
    expect(await limitsOf()).toEqual({ maxPdfSizeMb: 5, maxPdfPages: 1_500 });
    expect((await upload()).status).toBe(202);

    // Over the server-wide ceiling, or empty: refused.
    for (const body of [{ maxPdfSizeMb: 201 }, { maxPdfPages: 10_001 }, { maxPdfPages: 0 }, {}]) {
      const res = await asAdmin(path, { method: "PATCH", body: JSON.stringify(body) });
      expect(res.status).toBe(400);
    }

    const listed = (await (await asAdmin("/members")).json()) as {
      members: Array<{ email: string; maxPdfPages: number | null; limits: unknown }>;
      ceiling: unknown;
    };
    expect(listed.ceiling).toEqual({ maxPdfSizeMb: 200, maxPdfPages: 10_000 });
    expect(listed.members[0]?.limits).toEqual(listed.ceiling);
    expect(listed.members.find((m) => m.email === judy.email)).toMatchObject({
      maxPdfPages: null,
      limits: { maxPdfSizeMb: 5, maxPdfPages: 1_500 },
    });

    await db.delete(user).where(eq(user.id, judy.id));
    await forgetAllowed([judy]);
  });

  test("roles can be changed", async () => {
    const path = `/members/${encodeURIComponent(frank.email)}`;
    const res = await asAdmin(path, { method: "PATCH", body: JSON.stringify({ role: "admin" }) });
    expect(res.status).toBe(200);
    expect(await (await request("/api/access/me", frank)).json()).toMatchObject({
      access: "admin",
    });
  });
});
