import { createClient } from "redis";
import { childLogger } from "../lib/logger.ts";

export type RedisConnection = ReturnType<typeof newClient>;

const log = childLogger("redis");
const MAX_RECONNECT_DELAY_MS = 5_000;

/**
 * The shared Redis connection (official `redis` package). Connects in the
 * background and keeps reconnecting; commands fail immediately while it's
 * down (no offline queue), so the rate limiters fall back to memory instead
 * of making requests wait.
 */
export function connectRedis(url: string): RedisConnection {
  const client = newClient(url);

  let down = false;
  client.on("ready", () => {
    if (down) log.info("redis reconnected");
    down = false;
  });
  client.on("error", (error) => {
    // Reconnect attempts repeat the same error; report the outage once.
    if (down) return;
    down = true;
    log.error({ err: error }, "redis unavailable; rate limits fall back to memory");
  });

  client.connect().catch(() => {
    // Reported by the "error" handler; the client keeps retrying.
  });
  return client;
}

function newClient(url: string) {
  return createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 2_000,
      reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, MAX_RECONNECT_DELAY_MS),
    },
  });
}
