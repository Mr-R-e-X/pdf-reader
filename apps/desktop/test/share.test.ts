import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalApi, pdfPathFor } from "../src/core/api.ts";
import { nowIso, openDatabase, run, type Db } from "../src/core/db.ts";
import { createRemote } from "@pdf-reader/local-core";
import { createNodePlatform } from "../src/core/node-platform.ts";
import { createShareServer, lanAddresses, shareUrl } from "../src/core/share.ts";

const PUBLIC_ID = "00000000-0000-4000-8000-000000000001";
const PRIVATE_ID = "00000000-0000-4000-8000-000000000002";
const PDF = new TextEncoder().encode("%PDF-1.4 pretend pdf");

let db: Db;
let pdfDir: string;

function addUpload(id: string, filename: string, isPrivate: boolean) {
  const now = nowIso();
  run(
    db,
    `INSERT INTO document_uploads (id, filename, size_bytes, content_hash, is_private, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    filename,
    PDF.byteLength,
    createHash("sha256").update(PDF).digest("hex"),
    isPrivate ? 1 : 0,
    now,
    now,
  );
  writeFileSync(pdfPathFor(pdfDir, id), PDF);
}

beforeAll(() => {
  db = openDatabase(":memory:");
  pdfDir = mkdtempSync(join(tmpdir(), "margin-share-"));
  addUpload(PUBLIC_ID, "deep_work.pdf", false);
  addUpload(PRIVATE_ID, "diary.pdf", true);
});

afterAll(() => rmSync(pdfDir, { recursive: true, force: true }));

describe("share server", () => {
  const share = () =>
    createShareServer({ db, pdfDir, deviceName: "Test PC", addresses: () => ["127.0.0.1"] });

  test("serves public PDFs to whoever holds the token, until stopped", async () => {
    const server = share();
    const status = await server.start();
    if (!status.active || !status.url) throw new Error("expected an active share with a url");
    expect(status.qrSvg).toContain("<svg");
    expect(status.sharedCount).toBe(1);
    // Starting again keeps the same session.
    expect(await server.start()).toMatchObject({ url: status.url });

    const token = new URL(status.url).searchParams.get("token")!;
    const base = `http://127.0.0.1:${status.port}`;
    const auth = { headers: { Authorization: `Bearer ${token}` } };

    expect((await fetch(`${base}/v1/info`)).status).toBe(401);
    expect(
      (await fetch(`${base}/v1/info`, { headers: { Authorization: "Bearer nope" } })).status,
    ).toBe(401);

    const info = await (await fetch(`${base}/v1/info?token=${token}`)).json();
    expect(info).toMatchObject({ protocol: 1, app: "Margin", deviceName: "Test PC" });

    const { documents } = (await (await fetch(`${base}/v1/documents`, auth)).json()) as {
      documents: Array<{ id: string; title: string }>;
    };
    expect(documents.map((d) => d.id)).toEqual([PUBLIC_ID]);
    expect(documents[0]!.title).toBe("deep work");

    const file = await fetch(`${base}/v1/documents/${PUBLIC_ID}/file`, auth);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(file.headers.get("content-length")).toBe(String(PDF.byteLength));
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);

    expect((await fetch(`${base}/v1/documents/${PRIVATE_ID}/file`, auth)).status).toBe(404);
    expect((await fetch(`${base}/v1/documents/${PRIVATE_ID}/thumbnail`, auth)).status).toBe(404);

    // Made private mid-share: gone at once.
    run(db, "UPDATE document_uploads SET is_private = 1 WHERE id = ?", PUBLIC_ID);
    expect((await fetch(`${base}/v1/documents/${PUBLIC_ID}/file`, auth)).status).toBe(404);
    run(db, "UPDATE document_uploads SET is_private = 0 WHERE id = ?", PUBLIC_ID);

    await server.stop();
    expect(await server.status()).toEqual({ active: false });
    await expect(fetch(`${base}/v1/info`, auth)).rejects.toThrow();
  });

  test("a new share gets a new token", async () => {
    const server = share();
    const first = await server.start();
    await server.stop();
    const second = await server.start();
    await server.stop();
    if (!first.active || !second.active) throw new Error("expected active shares");
    expect(new URL(second.url!).searchParams.get("token")).not.toBe(
      new URL(first.url!).searchParams.get("token"),
    );
  });

  test("no network: sharing is on but there's no code yet", async () => {
    const server = createShareServer({ db, pdfDir, deviceName: "Test PC", addresses: () => [] });
    expect(await server.start()).toMatchObject({ active: true, url: null, qrSvg: null, hosts: [] });
    await server.stop();
  });

  test("the local API turns sharing on and off", async () => {
    const api = createLocalApi({ db, pdfDir, enqueue: () => {}, share: share() });
    const on = await (await api.request("http://app/api/share", { method: "POST" })).json();
    expect(on).toMatchObject({ active: true, sharedCount: 1 });
    expect((await api.request("http://app/api/share", { method: "DELETE" })).status).toBe(204);
    expect(await (await api.request("http://app/api/share")).json()).toEqual({ active: false });
  });
});

describe("sending and receiving", () => {
  const PDF2 = new TextEncoder().encode("%PDF-1.7 another pretend pdf");

  test("a phone sends a PDF; sending it again is a duplicate", async () => {
    const queued: string[] = [];
    const server = createShareServer({
      db,
      pdfDir,
      deviceName: "Test PC",
      addresses: () => ["127.0.0.1"],
      enqueue: (id) => queued.push(id),
    });
    const status = await server.start();
    if (!status.active || !status.url) throw new Error("expected an active share");
    const token = new URL(status.url).searchParams.get("token")!;
    const base = `http://127.0.0.1:${status.port}`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/pdf",
      "X-Filename": encodeURIComponent("Café notes.pdf"),
    };

    const info = await (await fetch(`${base}/v1/info?token=${token}`)).json();
    expect(info).toMatchObject({ accepts: ["upload"], platform: "desktop" });

    expect(
      (
        await fetch(`${base}/v1/documents`, {
          method: "POST",
          body: PDF2,
          headers: { ...headers, Authorization: "Bearer nope" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(`${base}/v1/documents`, {
          method: "POST",
          body: new TextEncoder().encode("nope"),
          headers,
        })
      ).status,
    ).toBe(415);

    const first = await fetch(`${base}/v1/documents`, { method: "POST", body: PDF2, headers });
    expect(first.status).toBe(201);
    const { id, duplicate } = (await first.json()) as { id: string; duplicate: boolean };
    expect(duplicate).toBe(false);
    expect(queued).toEqual([id]);
    expect(await server.status()).toMatchObject({ received: 1 });

    const again = await fetch(`${base}/v1/documents`, { method: "POST", body: PDF2, headers });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id, duplicate: true });
    expect(queued).toEqual([id]);

    const row = db
      .prepare("SELECT filename, size_bytes AS size FROM document_uploads WHERE id = ?")
      .get(id);
    expect(row).toEqual({ filename: "Café notes.pdf", size: PDF2.byteLength });
    await server.stop();
  });

  test("another library connects, receives and sends back", async () => {
    const server = createShareServer({
      db,
      pdfDir,
      deviceName: "Test PC",
      addresses: () => ["10.255.255.1", "127.0.0.1"], // the first can't be reached
      enqueue: () => {},
    });
    const status = await server.start();
    if (!status.active || !status.url) throw new Error("expected an active share");

    const phoneDb = openDatabase(":memory:");
    const phoneDir = mkdtempSync(join(tmpdir(), "margin-phone-"));
    const phoneQueue: string[] = [];
    const phone = createRemote({
      db: phoneDb,
      platform: createNodePlatform(phoneDir),
      enqueue: (id) => phoneQueue.push(id),
    });
    try {
      expect(await phone.connect("hello")).toEqual({ error: expect.stringContaining("Margin") });

      const connected = await phone.connect(status.url);
      if ("error" in connected) throw new Error(connected.error);
      expect(connected.device).toMatchObject({ deviceName: "Test PC", accepts: ["upload"] });
      const shared = connected.documents.find((d) => d.id === PUBLIC_ID)!;
      expect(shared).toMatchObject({ title: "deep work", have: false });
      expect(connected.documents.some((d) => d.id === PRIVATE_ID)).toBe(false);

      phone.receive([PUBLIC_ID]);
      const received = await waitFor(
        () => phone.status().transfers[0]!,
        (t) => t.state !== "queued" && t.state !== "active",
      );
      expect(received).toMatchObject({ state: "done", bytesDone: PDF.byteLength });
      expect(phoneQueue).toEqual([received.localId!]);
      expect(phone.status().documents.find((d) => d.id === PUBLIC_ID)?.have).toBe(true);

      // Received already: a second receive is a duplicate, not a second copy.
      phone.receive([PUBLIC_ID]);
      expect(phone.status().transfers).toHaveLength(1);

      // And back: the desktop already has it (same bytes), so it's a duplicate there.
      phone.send([received.localId!]);
      const sent = await waitFor(
        () => phone.status().transfers.find((t) => t.direction === "send")!,
        (t) => t.state !== "queued" && t.state !== "active",
      );
      expect(sent.state).toBe("duplicate");
    } finally {
      phone.disconnect();
      await server.stop();
      rmSync(phoneDir, { recursive: true, force: true });
    }
  });
});

async function waitFor<T>(read: () => T, done: (value: T) => boolean, ms = 5000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = read();
    if (done(value)) return value;
    if (Date.now() > until) throw new Error(`timed out: ${JSON.stringify(value)}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("lanAddresses", () => {
  const entry = (address: string, internal = false) =>
    ({ address, family: "IPv4", internal, netmask: "255.255.255.0", mac: "", cidr: null }) as const;

  test("keeps Wi‑Fi, Ethernet and hotspot addresses, best first", () => {
    expect(
      lanAddresses({
        lo: [entry("127.0.0.1", true)],
        docker0: [entry("172.17.0.1")],
        "br-1a2b": [entry("172.18.0.1")],
        tailscale0: [entry("100.101.1.2")],
        wg0: [entry("10.8.0.2")],
        "vEthernet (WSL)": [entry("172.29.0.1")],
        enp3s0: [entry("192.168.1.20")],
        wlp2s0: [entry("172.20.10.3"), entry("169.254.10.1")],
        "Local Area Connection* 10": [entry("192.168.137.1")],
        usb0: [entry("192.168.43.120")],
        bridge100: [entry("192.168.2.1")],
      }),
    ).toEqual(["172.20.10.3", "192.168.1.20", "192.168.137.1", "192.168.43.120", "192.168.2.1"]);
  });

  test("nothing usable → empty", () => {
    expect(
      lanAddresses({ lo: [entry("127.0.0.1", true)], docker0: [entry("172.17.0.1")] }),
    ).toEqual([]);
  });

  test("the QR url carries the other addresses", () => {
    const url = new URL(shareUrl(["192.168.1.20", "172.20.10.3"], 4000, "abc")!);
    expect(url.host).toBe("192.168.1.20:4000");
    expect(url.searchParams.get("token")).toBe("abc");
    expect(url.searchParams.get("alt")).toBe("172.20.10.3");
    expect(shareUrl([], 4000, "abc")).toBeNull();
  });
});
