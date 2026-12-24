import { stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { net, protocol } from "electron";

/**
 * Everything the window loads comes from `margin://app`: the client build
 * (as a single-page app) and, under `/api`, the local backend. One origin,
 * so the web client's `fetch(API_URL + path)` and `<img src>` URLs work
 * unchanged, with no CORS and no cookies.
 */
export const SCHEME = "margin";
export const APP_ORIGIN = `${SCHEME}://app`;

/** Must run before the app is ready. */
export function registerScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        codeCache: true,
      },
    },
  ]);
}

export function handleScheme({
  api,
  rendererDir,
}: {
  api: { fetch: (request: Request) => Response | Promise<Response> };
  /** The client's desktop build; null in dev, where Vite serves the window. */
  rendererDir: string | null;
}) {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== "app") return new Response("Not found", { status: 404 });
    if (url.pathname.startsWith("/api/")) return api.fetch(request);
    if (!rendererDir) return new Response("Not found", { status: 404 });
    return serveStatic(rendererDir, url.pathname);
  });
}

async function serveStatic(root: string, pathname: string): Promise<Response> {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  const file = join(root, relative);
  // Never outside the build folder.
  if (file !== root && !file.startsWith(root + sep)) {
    return new Response("Not found", { status: 404 });
  }
  if (await isFile(file)) return net.fetch(pathToFileURL(file).href);
  // A missing asset is a 404; any other path is a page of the app.
  if (extname(relative)) return new Response("Not found", { status: 404 });
  return net.fetch(pathToFileURL(join(root, "index.html")).href);
}

async function isFile(path: string) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}
