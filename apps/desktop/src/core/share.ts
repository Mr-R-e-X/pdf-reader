import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { getRequestListener } from "@hono/node-server";
import {
  createShareApp,
  isPrivateIpv4,
  newShareToken,
  shareStatus,
  type Db,
  type ShareController,
  type ShareStatus,
} from "@pdf-reader/local-core";
import { createNodePlatform } from "./node-platform.ts";

/**
 * Share to phone: while the "Share to phone" dialog is open, this computer
 * serves its public PDFs to phones on the same network, and accepts PDFs
 * they send. The protocol is in @pdf-reader/local-core (share-app.ts),
 * shared with the phone app, which runs the same server.
 */
export {
  SHARE_PROTOCOL,
  shareUrl,
  type ShareController,
  type ShareStatus,
} from "@pdf-reader/local-core";

type Interfaces = ReturnType<typeof networkInterfaces>;

/**
 * Docker, VMs and VPNs: addresses a phone on the same Wi‑Fi can't reach.
 * Not hotspots: Windows' is "Local Area Connection* N", macOS Internet
 * Sharing's is "bridge100"; both are kept.
 */
const VIRTUAL_INTERFACE =
  /^(lo\d*$|docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|utun|tailscale|wg|zt|awdl|llw)|vethernet|virtualbox|vmware|hyper-v|loopback/i;
const WIFI_INTERFACE = /^(wl|wlan|wi-?fi)|wireless/i;
const WIRED_INTERFACE = /^(en|eth|ethernet)/i;

/**
 * This computer's local network addresses (IPv4), best first: Wi‑Fi, then
 * Ethernet, then anything else private, such as the adapter a Windows
 * hotspot or a phone's USB tethering adds. Hotspots hand out ordinary private
 * addresses (an iPhone 172.20.10.x, Android 192.168.43.x or a random
 * 10.x / 192.168.x), so they're kept like any home network.
 */
export function lanAddresses(interfaces: Interfaces = networkInterfaces()): string[] {
  const found: Array<{ address: string; rank: number; order: number }> = [];
  let order = 0;
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries || VIRTUAL_INTERFACE.test(name)) continue;
    const rank = WIFI_INTERFACE.test(name) ? 0 : WIRED_INTERFACE.test(name) ? 1 : 2;
    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal || !isPrivateIpv4(entry.address)) continue;
      if (!found.some((f) => f.address === entry.address)) {
        found.push({ address: entry.address, rank, order: order++ });
      }
    }
  }
  return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map((f) => f.address);
}

/**
 * The share server: off until `start()`, on every network address (so it's
 * still reachable after this computer joins another network), with a new
 * token each time it starts.
 */
export function createShareServer({
  db,
  pdfDir,
  deviceName,
  enqueue,
  addresses = () => lanAddresses(),
}: {
  db: Db;
  pdfDir: string;
  deviceName: string;
  /** Queue a PDF a phone sent (see processUpload); leave out to refuse uploads. */
  enqueue?: (id: string) => void;
  /** For tests: where this computer can be reached. */
  addresses?: () => string[];
}): ShareController {
  const platform = createNodePlatform(pdfDir);
  let session:
    | {
        server: Server;
        sockets: Set<Socket>;
        port: number;
        token: string;
        received: number;
        qr: Map<string, string>;
      }
    | undefined;
  let starting: Promise<void> | undefined;

  async function listen() {
    const token = newShareToken(platform);
    const app = createShareApp({
      db,
      platform,
      deviceName,
      devicePlatform: "desktop",
      token,
      enqueue,
      onReceived: () => {
        if (session) session.received++;
      },
    });
    const server = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }));
    const sockets = new Set<Socket>();
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "0.0.0.0", () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    session = { server, sockets, port, token, received: 0, qr: new Map() };
  }

  async function status(): Promise<ShareStatus> {
    if (!session) return { active: false };
    const { port, token, qr, received } = session;
    return shareStatus({ db, hosts: addresses(), port, token, deviceName, received, qr });
  }

  return {
    async start() {
      if (!session) {
        starting ??= listen().finally(() => (starting = undefined));
        await starting;
      }
      return status();
    },
    async stop() {
      await starting?.catch(() => {});
      const current = session;
      session = undefined;
      if (!current) return;
      for (const socket of current.sockets) socket.destroy();
      await new Promise<void>((resolve) => current.server.close(() => resolve()));
    },
    status,
  };
}
