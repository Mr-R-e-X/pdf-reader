import { FILE_HEADER } from "./web";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  pfb: "application/octet-stream",
  bcmap: "application/octet-stream",
  wasm: "application/wasm",
  txt: "text/plain; charset=utf-8",
  webmanifest: "application/manifest+json",
};

export function contentType(path: string) {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return TYPES[ext] ?? "application/octet-stream";
}

/**
 * Serve the app's pages from `root` (a file:// directory URI), like the
 * desktop's margin:// protocol: a missing asset is a 404, any other path is
 * a page of the app (index.html). `exists` checks a file under root.
 */
export function serveStatic(
  root: string,
  pathname: string,
  exists: (uri: string) => boolean,
  extraHeaders: Record<string, string> = {},
): Response {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  // Never outside the build folder.
  const parts = relative.split("/").filter((p) => p && p !== ".");
  if (parts.some((p) => p === ".." || p.includes("\\")))
    return new Response("Not found", { status: 404 });
  const base = root.endsWith("/") ? root : `${root}/`;
  const path = parts.join("/");
  const hasExtension = /\.[a-z0-9]+$/i.test(path);
  let uri = path ? `${base}${parts.map(encodeURIComponent).join("/")}` : "";
  if (uri && !hasExtension && exists(`${uri}/index.html`)) uri = `${uri}/index.html`;
  if (!uri || !exists(uri)) {
    if (hasExtension) return new Response("Not found", { status: 404 });
    uri = `${base}index.html`;
  }
  const immutable = /\/assets\//.test(uri);
  return new Response(null, {
    status: 200,
    headers: {
      "Content-Type": contentType(uri),
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      ...extraHeaders,
      [FILE_HEADER]: uri,
    },
  });
}
