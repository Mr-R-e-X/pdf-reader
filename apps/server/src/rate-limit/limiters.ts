import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
  type RateLimiterAbstract,
} from "rate-limiter-flexible";
import { DEFAULT_DECAY_SECONDS, DEFAULT_PENALTIES, type RateLimitPolicy } from "./policies.ts";
import type { RedisConnection } from "./redis.ts";

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the window resets, or the block lifts. */
  resetSeconds: number;
  /** Seconds to wait before retrying (refused requests only). */
  retryAfterSeconds: number;
  /** Strikes in the current series (refused requests only). */
  strikes: number;
  /** This request caused a new block, as opposed to retrying during one. */
  newlyBlocked: boolean;
};

/**
 * Progressive limiting on rate-limiter-flexible, for one policy:
 *
 * - `requests` counts requests per window (`limit` per `windowSeconds`).
 * - The request that first goes over is a strike: `strikes` remembers how
 *   many in a row (forgiven `decaySeconds` after the latest one), and the
 *   key is blocked for that strike's penalty (1 min → 5 min → 15 min → 1 h
 *   → 6 h by default). Retrying during a block keeps failing without adding
 *   strikes.
 *
 * With Redis, both live there (atomic across server processes); while Redis
 * is unreachable each falls back to an in-memory twin (`insuranceLimiter`).
 * Without Redis, memory only.
 */
export class ProgressiveLimiter {
  private readonly requests: RateLimiterAbstract;
  private readonly strikes: RateLimiterAbstract;
  private readonly penalties: readonly number[];
  private readonly decaySeconds: number;

  constructor(
    readonly policy: RateLimitPolicy,
    redis: RedisConnection | null,
  ) {
    this.penalties = policy.penaltiesSeconds ?? DEFAULT_PENALTIES;
    this.decaySeconds = policy.decaySeconds ?? DEFAULT_DECAY_SECONDS;
    const requests = {
      keyPrefix: `pdf-reader:rl:${policy.name}`,
      points: policy.limit,
      duration: policy.windowSeconds,
    };
    const strikes = {
      keyPrefix: `pdf-reader:rl-strikes:${policy.name}`,
      points: Number.MAX_SAFE_INTEGER,
      duration: this.decaySeconds,
    };
    this.requests = store(requests, redis);
    this.strikes = store(strikes, redis);
  }

  async consume(key: string): Promise<RateLimitDecision> {
    const { limit } = this.policy;
    try {
      const res = await this.requests.consume(key);
      return {
        allowed: true,
        limit,
        remaining: res.remainingPoints,
        resetSeconds: seconds(res.msBeforeNext),
        retryAfterSeconds: 0,
        strikes: 0,
        newlyBlocked: false,
      };
    } catch (rejection) {
      // Store errors only surface without an insurance limiter; let the caller decide.
      if (!(rejection instanceof RateLimiterRes)) throw rejection;

      // Over the limit, but not the request that crossed it: an existing block.
      if (rejection.consumedPoints !== limit + 1) {
        const strikes = (await this.strikes.get(key))?.consumedPoints ?? 0;
        return this.refused(seconds(rejection.msBeforeNext), strikes, false);
      }

      // The request that crossed the limit: a new strike, blocked progressively longer.
      const strikes = ((await this.strikes.get(key))?.consumedPoints ?? 0) + 1;
      // `set` (not `penalty`) restarts the decay clock from this violation.
      await this.strikes.set(key, strikes, this.decaySeconds);
      const penalty = this.penalties[Math.min(strikes, this.penalties.length) - 1] ?? 60;
      await this.requests.block(key, penalty);
      return this.refused(penalty, strikes, true);
    }
  }

  private refused(waitSeconds: number, strikes: number, newlyBlocked: boolean): RateLimitDecision {
    return {
      allowed: false,
      limit: this.policy.limit,
      remaining: 0,
      resetSeconds: waitSeconds,
      retryAfterSeconds: Math.max(1, waitSeconds),
      strikes,
      newlyBlocked,
    };
  }
}

type StoreOptions = { keyPrefix: string; points: number; duration: number };

function store(options: StoreOptions, redis: RedisConnection | null): RateLimiterAbstract {
  if (!redis) return new RateLimiterMemory(options);
  return new RateLimiterRedis({
    ...options,
    storeClient: redis,
    useRedisPackage: true,
    // Don't wait on a dead connection: go straight to the in-memory twin.
    rejectIfRedisNotReady: true,
    insuranceLimiter: new RateLimiterMemory(options),
  });
}

function seconds(ms: number) {
  return Math.max(0, Math.ceil(ms / 1000));
}

/** "a minute", "5 minutes", "an hour", "6 hours" (rounded up). */
export function humanWait(waitSeconds: number) {
  const minutes = Math.ceil(waitSeconds / 60);
  if (minutes <= 1) return "a minute";
  if (minutes < 60) return `${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "an hour" : `${hours} hours`;
}
