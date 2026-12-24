import { describe, expect, test } from "bun:test";
import {
  base64ToBytes,
  bytesToBase64,
  isPrivateIpv4,
  parseMultipart,
  parseShareUrl,
  safeEqual,
  shareUrl,
  utf8Decode,
  utf8Encode,
} from "../src/index.ts";

describe("bytes", () => {
  test("base64 round trip, both alphabets", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 255, 256, 1000]) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 37) & 255);
      const b64 = bytesToBase64(bytes);
      expect(b64).toBe(Buffer.from(bytes).toString("base64"));
      expect(base64ToBytes(b64)).toEqual(bytes);
      expect(base64ToBytes(bytesToBase64(bytes, true))).toEqual(bytes);
    }
  });

  test("utf8 without TextEncoder", () => {
    const text = "Café — 書 🙂";
    expect(utf8Encode(text)).toEqual(new Uint8Array(Buffer.from(text)));
    expect(utf8Decode(new Uint8Array(Buffer.from(text)))).toBe(text);
  });

  test("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("multipart", () => {
  test("reads what a browser sends, binary intact", async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x0d, 0x0a, 0x2d, 0x2d, 0x00, 0xff]);
    const form = new FormData();
    form.append("file", new File([bytes], "Ünïcode name.pdf", { type: "application/pdf" }));
    form.append("folderId", "f1");
    const req = new Request("http://x/", { method: "POST", body: form });
    const parts = parseMultipart(
      new Uint8Array(await req.arrayBuffer()),
      req.headers.get("content-type")!,
    );
    expect(parts).toEqual([
      { kind: "file", name: "file", filename: "Ünïcode name.pdf", type: "application/pdf", bytes },
      { kind: "field", name: "folderId", value: "f1" },
    ]);
  });

  test("not multipart → null", () => {
    expect(parseMultipart(utf8Encode("hello"), "text/plain")).toBeNull();
  });
});

describe("share url", () => {
  test("round trip", () => {
    const url = shareUrl(["192.168.1.2", "10.0.0.5"], 5123, "tok-_en")!;
    expect(parseShareUrl(url)).toEqual({
      hosts: ["192.168.1.2", "10.0.0.5"],
      port: 5123,
      token: "tok-_en",
    });
  });

  test("rejects anything else", () => {
    expect(parseShareUrl("https://example.com/?token=x")).toBeNull();
    expect(parseShareUrl("http://192.168.1.2:80/")).toBeNull();
    expect(parseShareUrl("hello")).toBeNull();
  });

  test("private ranges only", () => {
    expect(["10.1.2.3", "172.16.0.1", "172.31.9.9", "192.168.43.1"].every(isPrivateIpv4)).toBe(
      true,
    );
    expect(
      ["172.32.0.1", "100.64.0.1", "169.254.1.1", "8.8.8.8", "1.2.3"].some(isPrivateIpv4),
    ).toBe(false);
  });
});
