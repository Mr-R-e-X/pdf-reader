/**
 * Just enough of the web's Request, Response and Headers for Hono, for
 * Hermes. React Native's own (from whatwg-fetch) can't hold binary bodies:
 * its Blob refuses ArrayBuffers, so `new Response(uint8Array)` throws, and
 * Hono answers figures, covers and PDFs that way. Installed as globals by
 * `installWebGlobals()` before Hono runs; pure TypeScript, so it's tested
 * under Bun (test/web.test.ts).
 */
import { concatBytes, utf8Decode, utf8Encode } from "@pdf-reader/local-core";

/** A response header the HTTP server replaces with that file's bytes. */
export const FILE_HEADER = "x-margin-file";

type HeadersInitLike =
  | MiniHeaders
  | Headers
  | Array<[string, string]>
  | Record<string, string>
  | undefined
  | null;

export class MiniHeaders {
  #map = new Map<string, string[]>();

  constructor(init?: HeadersInitLike) {
    if (!init) return;
    if (
      init instanceof MiniHeaders ||
      (typeof (init as Headers).forEach === "function" && !Array.isArray(init))
    ) {
      (init as MiniHeaders).forEach((value, key) => this.append(key, value));
    } else if (Array.isArray(init)) {
      for (const [key, value] of init) this.append(key, value);
    } else {
      for (const key of Object.keys(init)) this.append(key, (init as Record<string, string>)[key]!);
    }
  }

  append(name: string, value: string) {
    const key = name.toLowerCase();
    const list = this.#map.get(key);
    if (list) list.push(String(value));
    else this.#map.set(key, [String(value)]);
  }
  set(name: string, value: string) {
    this.#map.set(name.toLowerCase(), [String(value)]);
  }
  get(name: string): string | null {
    const list = this.#map.get(name.toLowerCase());
    return list ? list.join(", ") : null;
  }
  getSetCookie(): string[] {
    return [...(this.#map.get("set-cookie") ?? [])];
  }
  has(name: string) {
    return this.#map.has(name.toLowerCase());
  }
  delete(name: string) {
    this.#map.delete(name.toLowerCase());
  }
  forEach(fn: (value: string, key: string, parent: MiniHeaders) => void) {
    for (const [key, list] of this.#map) {
      if (key === "set-cookie") for (const value of list) fn(value, key, this);
      else fn(list.join(", "), key, this);
    }
  }
  *entries(): IterableIterator<[string, string]> {
    const out: Array<[string, string]> = [];
    this.forEach((value, key) => out.push([key, value]));
    yield* out;
  }
  *keys() {
    for (const [key] of this.entries()) yield key;
  }
  *values() {
    for (const [, value] of this.entries()) yield value;
  }
  [Symbol.iterator]() {
    return this.entries();
  }
}

type BodyLike = string | Uint8Array | ArrayBuffer | ArrayBufferView | null | undefined;

function toBytes(body: BodyLike): Uint8Array | null {
  if (body === null || body === undefined) return null;
  if (typeof body === "string") return utf8Encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body))
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  throw new TypeError("Unsupported body: only strings and bytes on this device");
}

class Body {
  #bytes: Uint8Array | null;
  #used = false;
  constructor(body: BodyLike) {
    this.#bytes = toBytes(body);
  }
  get bodyUsed() {
    return this.#used;
  }
  /** Not a stream: Hono only checks it's there. */
  get body(): unknown {
    return this.#bytes;
  }
  /** The raw bytes (what the HTTP server writes). */
  get bytesOrNull(): Uint8Array | null {
    return this.#bytes;
  }
  #take(): Uint8Array {
    if (this.#used) throw new TypeError("Body already read");
    this.#used = true;
    return this.#bytes ?? new Uint8Array(0);
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    const bytes = this.#take();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  async bytes(): Promise<Uint8Array> {
    return this.#take().slice();
  }
  async text(): Promise<string> {
    return utf8Decode(this.#take());
  }
  async json(): Promise<unknown> {
    return JSON.parse(await this.text());
  }
  async formData(): Promise<never> {
    throw new TypeError("formData() isn't available here; see parseMultipart");
  }
  async blob(): Promise<never> {
    throw new TypeError("blob() isn't available here");
  }
}

const NEVER_ABORTED = {
  aborted: false,
  reason: undefined,
  addEventListener() {},
  removeEventListener() {},
  throwIfAborted() {},
};

export class MiniRequest extends Body {
  readonly url: string;
  readonly method: string;
  readonly headers: MiniHeaders;
  readonly signal: unknown;
  constructor(
    input: string | MiniRequest,
    init: { method?: string; headers?: HeadersInitLike; body?: BodyLike; signal?: unknown } = {},
  ) {
    super(init.body ?? null);
    const from = typeof input === "string" ? null : input;
    this.url = from ? from.url : (input as string);
    this.method = (init.method ?? from?.method ?? "GET").toUpperCase();
    this.headers = new MiniHeaders(init.headers ?? from?.headers);
    this.signal = init.signal ?? NEVER_ABORTED;
  }
  clone(): MiniRequest {
    return new MiniRequest(this.url, {
      method: this.method,
      headers: this.headers,
      body: this.bytesOrNull,
    });
  }
}

export class MiniResponse extends Body {
  readonly status: number;
  readonly statusText: string;
  readonly headers: MiniHeaders;
  readonly type = "default";
  readonly redirected = false;
  readonly url = "";
  constructor(
    body?: BodyLike,
    init: { status?: number; statusText?: string; headers?: HeadersInitLike } = {},
  ) {
    super(body ?? null);
    this.status = init.status ?? 200;
    this.statusText = init.statusText ?? "";
    this.headers = new MiniHeaders(init.headers);
    if (typeof body === "string" && !this.headers.has("content-type")) {
      this.headers.set("content-type", "text/plain;charset=UTF-8");
    }
  }
  get ok() {
    return this.status >= 200 && this.status < 300;
  }
  clone(): MiniResponse {
    return new MiniResponse(this.bytesOrNull, {
      status: this.status,
      statusText: this.statusText,
      headers: this.headers,
    });
  }
  static json(data: unknown, init: { status?: number; headers?: HeadersInitLike } = {}) {
    const headers = new MiniHeaders(init.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new MiniResponse(JSON.stringify(data), { ...init, headers });
  }
  static redirect(url: string, status = 302) {
    return new MiniResponse(null, { status, headers: { Location: url } });
  }
}

/** Make Hono use these. Call once, before the first request. */
export function installWebGlobals(target: Record<string, unknown> = globalThis as never) {
  target.Headers = MiniHeaders;
  target.Request = MiniRequest;
  target.Response = MiniResponse;
}

export type Reply = {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | null;
  /** Stream this file instead of `body`. */
  file: string | null;
};

/** Turn what Hono answered into what the native HTTP server writes. */
export async function toReply(response: MiniResponse | Response): Promise<Reply> {
  const headers: Record<string, string> = {};
  let file: string | null = null;
  const cookies: string[] = [];
  response.headers.forEach((value, key) => {
    if (key === FILE_HEADER) file = value;
    else if (key === "set-cookie") cookies.push(value);
    else headers[key] = value;
  });
  // One Set-Cookie per line would need a list; the app sets at most one.
  if (cookies.length) headers["set-cookie"] = cookies[0]!;
  const body =
    file || response.status === 204 || response.status === 304
      ? null
      : response instanceof MiniResponse
        ? response.bytesOrNull
        : new Uint8Array(await response.arrayBuffer());
  return { status: response.status, headers, body, file };
}

export { concatBytes };
