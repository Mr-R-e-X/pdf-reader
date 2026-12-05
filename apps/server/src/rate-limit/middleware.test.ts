// Integration tests against the local database: run with `bun run test:integration`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { outsiders, request } from "../lib/test-auth.ts";

const [kim] = outsiders("kim");
const { db } = await import("#db/client");
const { user } = await import("#db/schema");
const { eq } = await import("drizzle-orm");
const { redis } = await import("./middleware.ts");

beforeAll(async () => {
  // The app connects to Redis in the background; count from the start in one place.
  for (let i = 0; redis && !redis.isReady && i < 50; i++) await Bun.sleep(20);
});

afterAll(async () => {
  await db.delete(user).where(eq(user.id, kim.id));
});

describe("rate limiting", () => {
  test("access requests: 5 an hour, then 429 with Retry-After and a clear message", async () => {
    await db.insert(user).values(kim);
    const send = () =>
      request("/api/access/requests", kim, { method: "POST", body: JSON.stringify({}) });

    for (let i = 0; i < 5; i++) {
      const ok = await send();
      expect(ok.status).toBe(201);
      expect(ok.headers.get("RateLimit-Remaining")).toBe(String(4 - i));
    }
    const refused = await send();
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("60");
    expect(await refused.json()).toEqual({
      error: "Too many access requests. Try again in a minute.",
      code: "rate_limited",
      retryAfter: 60,
    });
  });
});
