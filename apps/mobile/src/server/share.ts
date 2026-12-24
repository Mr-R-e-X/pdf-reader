import {
  createShareApp,
  newShareToken,
  shareStatus,
  type Db,
  type Platform,
  type ShareController,
  type ShareStatus,
} from "@pdf-reader/local-core";
import type { Hono } from "hono";

/**
 * This phone's share server (protocol in @pdf-reader/local-core,
 * share-app.ts): on while the "Share" tab is open, on every network address,
 * with a new token each time. `listen` and `close` start and stop the native
 * server; `hosts` lists this phone's addresses.
 */
export function createPhoneShare({
  db,
  platform,
  deviceName,
  devicePlatform,
  enqueue,
  listen,
  close,
  hosts,
  mount,
}: {
  db: Db;
  platform: Platform;
  deviceName: () => string;
  devicePlatform: string;
  enqueue: (id: string) => void;
  listen: () => number;
  close: () => void;
  hosts: () => string[];
  /** Route the share server's requests to `app` (null: refuse them). */
  mount: (app: Hono | null) => void;
}): ShareController {
  let session: { port: number; token: string; received: number; qr: Map<string, string> } | null =
    null;

  async function status(): Promise<ShareStatus> {
    if (!session) return { active: false };
    const { port, token, received, qr } = session;
    return shareStatus({ db, hosts: hosts(), port, token, deviceName: deviceName(), received, qr });
  }

  return {
    async start() {
      if (!session) {
        const token = newShareToken(platform);
        const current = { port: 0, token, received: 0, qr: new Map<string, string>() };
        mount(
          createShareApp({
            db,
            platform,
            deviceName: deviceName(),
            devicePlatform,
            token,
            enqueue,
            onReceived: () => void current.received++,
          }) as unknown as Hono,
        );
        current.port = listen();
        session = current;
      }
      return status();
    },
    async stop() {
      session = null;
      mount(null);
      close();
    },
    status,
  };
}
