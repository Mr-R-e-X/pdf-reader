import type { Context, MiddlewareHandler } from "hono";
import { getConnInfo } from "hono/bun";
import { env } from "../lib/env.ts";
import { logger } from "../lib/logger.ts";
import type { RequestEnv } from "../lib/request-logger.ts";
import { humanWait, ProgressiveLimiter, type RateLimitDecision } from "./limiters.ts";
import type { RateLimitPolicy } from "./policies.ts";
import { connectRedis } from "./redis.ts";

/** Redis when configured (shared across processes); memory otherwise. */
export const redis = env.REDIS_URL ? connectRedis(env.REDIS_URL) : null;
export const rateLimitBackend = redis ? "redis" : "memory";

const limiters = new Map<string, ProgressiveLimiter>();

function limiterFor(policy: RateLimitPolicy) {
  let limiter = limiters.get(policy.name);
  if (!limiter) {
    limiter = new ProgressiveLimiter(policy, redis);
    limiters.set(policy.name, limiter);
  }
  return limiter;
}

/**
 * Count one request against `key`. Redis outages are covered by the
 * in-memory fallback; anything else unexpected fails open (logged) rather
 * than taking the API down with it.
 */
export async function consume(
  key: string,
  policy: RateLimitPolicy,
): Promise<RateLimitDecision | null> {
  try {
    return await limiterFor(policy).consume(key);
  } catch (error) {
    logger.error({ err: error, policy: policy.name }, "rate limiter failed; allowing request");
    return null;
  }
}

type Scope = "user" | "ip";

/**
 * Limit a route by `policy`, per signed-in user (after `requireAuth`) or per
 * client IP (for routes used before sign-in).
 */
export function rateLimit<E extends RequestEnv>(
  policy: RateLimitPolicy,
  scope: Scope = "user",
): MiddlewareHandler<E> {
  return async function limitRate(c, next) {
    const refused = await check(c, policy, scope);
    if (refused) return refused;
    return next();
  };
}

/** Apply `policy` now; returns the 429 response when refused, null when allowed. */
export async function check<E extends RequestEnv>(
  c: Context<E>,
  policy: RateLimitPolicy,
  scope: Scope,
) {
  const subject = scope === "user" ? c.get("user")?.id : clientIp(c);
  if (!subject) return null;
  const decision = await consume(`${scope}:${subject}`, policy);
  if (!decision) return null;

  c.header("RateLimit-Limit", String(decision.limit));
  c.header("RateLimit-Remaining", String(decision.remaining));
  c.header("RateLimit-Reset", String(decision.resetSeconds));
  if (decision.allowed) return null;

  const fields = {
    policy: policy.name,
    scope,
    strikes: decision.strikes,
    retryAfterSeconds: decision.retryAfterSeconds,
  };
  // A new block is worth attention; retries during one are just noise.
  if (decision.newlyBlocked) c.get("log").warn(fields, "rate limit exceeded; blocked");
  else c.get("log").debug(fields, "rate limited request refused");

  c.header("Retry-After", String(decision.retryAfterSeconds));
  return c.json(
    {
      error: `Too many ${policy.noun}. Try again in ${humanWait(decision.retryAfterSeconds)}.`,
      code: "rate_limited",
      retryAfter: decision.retryAfterSeconds,
    },
    429,
  );
}

/** The caller's IP: from the proxy header only when TRUST_PROXY is set. */
export function clientIp(c: Context) {
  if (env.TRUST_PROXY) {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    // No socket (e.g. app.request in tests).
    return "unknown";
  }
}
