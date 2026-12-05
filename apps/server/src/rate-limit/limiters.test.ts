// Runs against memory and, when REDIS_URL is set, the local Redis.
import { afterAll, describe, expect, test } from "bun:test";
import "../lib/test-auth.ts";
import { humanWait, ProgressiveLimiter } from "./limiters.ts";
import type { RateLimitPolicy } from "./policies.ts";
import { connectRedis, type RedisConnection } from "./redis.ts";

const { env } = await import("../lib/env.ts");
const redis = env.REDIS_URL ? connectRedis(env.REDIS_URL) : null;
const run = crypto.randomUUID().slice(0, 8);

afterAll(async () => {
  await redis?.close();
});

// One-second penalties keep the escalation test quick.
const policy = (name: string, limit = 2): RateLimitPolicy => ({
  name: `${name}-${run}`,
  limit,
  windowSeconds: 60,
  noun: "tests",
  penaltiesSeconds: [1, 2, 3],
  decaySeconds: 60,
});
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const backends: Array<[string, RedisConnection | null]> = [["memory", null]];
if (redis) backends.push(["redis", redis]);

for (const [backend, client] of backends) {
  describe(`progressive limiter (${backend})`, () => {
    test("counts down, then blocks progressively longer", async () => {
      const limiter = new ProgressiveLimiter(policy(`escalate-${backend}`), client);
      expect(await limiter.consume("k")).toMatchObject({ allowed: true, remaining: 1 });
      expect(await limiter.consume("k")).toMatchObject({ allowed: true, remaining: 0 });

      // Crossing the limit: strike 1, blocked for the first penalty.
      expect(await limiter.consume("k")).toMatchObject({
        allowed: false,
        strikes: 1,
        retryAfterSeconds: 1,
        newlyBlocked: true,
      });
      // Retrying during the block: still refused, no new strike.
      expect(await limiter.consume("k")).toMatchObject({
        allowed: false,
        strikes: 1,
        newlyBlocked: false,
      });

      // Block over: a fresh window, and the next violation is strike 2.
      await sleep(1_100);
      expect(await limiter.consume("k")).toMatchObject({ allowed: true });
      expect(await limiter.consume("k")).toMatchObject({ allowed: true });
      expect(await limiter.consume("k")).toMatchObject({
        allowed: false,
        strikes: 2,
        retryAfterSeconds: 2,
        newlyBlocked: true,
      });
    });

    test("keys and policies are independent", async () => {
      const limiter = new ProgressiveLimiter(policy(`independent-${backend}`, 1), client);
      expect((await limiter.consume("a")).allowed).toBe(true);
      expect((await limiter.consume("a")).allowed).toBe(false);
      expect((await limiter.consume("b")).allowed).toBe(true);
    });

    test("concurrent requests are counted exactly, with one new block", async () => {
      const limiter = new ProgressiveLimiter(policy(`burst-${backend}`, 10), client);
      const decisions = await Promise.all(Array.from({ length: 15 }, () => limiter.consume("k")));
      expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
      expect(decisions.filter((d) => !d.allowed)).toHaveLength(5);
      expect(decisions.filter((d) => d.newlyBlocked)).toHaveLength(1);
    });
  });
}

test("with Redis unreachable, limits still apply from memory, without waiting", async () => {
  const unreachable = connectRedis("redis://localhost:6390");
  const limiter = new ProgressiveLimiter(policy("outage", 1), unreachable);
  const started = performance.now();
  expect((await limiter.consume("k")).allowed).toBe(true);
  expect((await limiter.consume("k")).allowed).toBe(false);
  expect(performance.now() - started).toBeLessThan(100);
  await unreachable.destroy();
});

test("human wait times", () => {
  expect(humanWait(30)).toBe("a minute");
  expect(humanWait(300)).toBe("5 minutes");
  expect(humanWait(3600)).toBe("an hour");
  expect(humanWait(6 * 3600)).toBe("6 hours");
});
