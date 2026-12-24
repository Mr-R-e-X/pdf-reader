import { requireNativeModule, type EventSubscription } from "expo";

export type NativeRequest = {
  id: string;
  /** Which server: "local" (the app's own pages) or "share". */
  server: string;
  method: string;
  /** Path and query, as sent. */
  target: string;
  /** Lowercase names; repeated headers joined with ", ". */
  headers: Record<string, string>;
  /** The caller's address. */
  remote: string;
};

export type IncomingFile = { uri: string; name: string; size: number | null; type: string | null };

type MarginNativeModule = {
  startServer(name: string, host: string, port: number): number;
  stopServer(name: string): void;
  takeBody(id: string): Uint8Array;
  respond(
    id: string,
    status: number,
    headers: Record<string, string>,
    body: Uint8Array | null,
    file: string | null,
  ): void;
  lanAddresses(): string[];
  deviceName(): string;
  takeIncomingFiles(): IncomingFile[];
  copyUri(uri: string, destination: string): Promise<number>;
  addListener(event: "request", listener: (request: NativeRequest) => void): EventSubscription;
  addListener(event: "incomingFiles", listener: () => void): EventSubscription;
};

export const MarginNative = requireNativeModule<MarginNativeModule>("MarginNative");
