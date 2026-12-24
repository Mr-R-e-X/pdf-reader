import { MarginNative, type NativeRequest } from "../../modules/margin-native/src";
import { MiniRequest, toReply } from "./web";

type FetchApp = { fetch: (request: Request) => Response | Promise<Response> };

const apps = new Map<string, FetchApp>();

/** Answer requests to native server `name` with `app` (null: stop answering). */
export function mountServer(name: string, app: FetchApp | null) {
  if (app) apps.set(name, app);
  else apps.delete(name);
}

let listening = false;

/** Route every request the native HTTP servers get to the mounted Hono app. */
export function listenForRequests() {
  if (listening) return;
  listening = true;
  MarginNative.addListener("request", (request) => void answer(request));
}

async function answer(request: NativeRequest) {
  const app = apps.get(request.server);
  try {
    if (!app) {
      MarginNative.respond(request.id, 503, { "content-type": "text/plain" }, null, null);
      return;
    }
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const body = hasBody ? MarginNative.takeBody(request.id) : null;
    const host = request.headers.host ?? "127.0.0.1";
    const req = new MiniRequest(`http://${host}${request.target}`, {
      method: request.method,
      headers: request.headers,
      body,
    });
    const response = await app.fetch(req as unknown as Request);
    const reply = await toReply(response);
    MarginNative.respond(request.id, reply.status, reply.headers, reply.body, reply.file);
  } catch (error) {
    console.error("[http]", request.method, request.target, error);
    MarginNative.respond(request.id, 500, { "content-type": "text/plain" }, null, null);
  }
}
