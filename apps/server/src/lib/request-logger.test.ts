import { describe, expect, test } from "bun:test";
import { request } from "./test-auth.ts";

describe("request logger", () => {
  test("every response carries a request id", async () => {
    const res = await request("/health", null);
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("a caller's request id is kept when it looks like one", async () => {
    const res = await request("/api/access/me", null, {
      headers: { "x-request-id": "edge-1234abcd" },
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("x-request-id")).toBe("edge-1234abcd");
  });

  test("anything else is replaced", async () => {
    const res = await request("/health", null, { headers: { "x-request-id": "bad id\n" } });
    expect(res.headers.get("x-request-id")).not.toBe("bad id\n");
  });
});
