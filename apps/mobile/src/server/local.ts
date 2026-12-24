import {
  base64ToBytes,
  bytesToBase64,
  createLocalApi,
  markFailed,
  parseFailureMessage,
  PROCESSING_FAILED,
  safeEqual,
  saveParsed,
  type Db,
  type LocalApiOptions,
  type ParsedUpload,
  type Platform,
} from "@pdf-reader/local-core";
import { Hono } from "hono";
import type { createParserQueue } from "./parser-queue";
import { serveStatic } from "./static";

export const LOCAL_HOST = "127.0.0.1";
/**
 * Fixed, so the page's origin (and what it keeps in localStorage, like
 * reader settings) is the same every launch.
 */
export const LOCAL_PORT = 47821;
export const LOCAL_ORIGIN = `http://${LOCAL_HOST}:${LOCAL_PORT}`;
const COOKIE = "margin_key";
/** The parser page's long poll. */
const NEXT_WAIT_MS = 25_000;

/**
 * The app's own server: the page (the client's mobile build), its API
 * (@pdf-reader/local-core, as on desktop), and the parser page's routes.
 *
 * Other apps on the phone can reach 127.0.0.1 too, so every API call needs
 * a key the page gets as an HttpOnly cookie: the WebViews open
 * `/?key=<key>` (the key is new each launch), which sets it and redirects.
 */
export function createLocalApp({
  db,
  platform,
  key,
  rendererRoot,
  exists,
  queue,
  api,
}: {
  db: Db;
  platform: Platform;
  key: string;
  /** file:// URI of the unpacked client build. */
  rendererRoot: () => string;
  exists: (uri: string) => boolean;
  queue: ReturnType<typeof createParserQueue>;
  api: Omit<LocalApiOptions, "db" | "platform" | "enqueue">;
}) {
  const hasKey = (cookie: string | undefined) => {
    const match = cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
    return match ? safeEqual(match.slice(COOKIE.length + 1), key) : false;
  };

  const parser = new Hono()
    .get("/next", async (c) => {
      const id = await queue.next(NEXT_WAIT_MS);
      return id ? c.json({ id }) : c.body(null, 204);
    })
    .get("/pdf/:id", async (c) => {
      const res = await platform.pdfs.response(c.req.param("id"), {
        "Content-Type": "application/pdf",
      });
      return res ?? c.json({ error: "Not found" }, 404);
    })
    .post("/result/:id", async (c) => {
      const id = c.req.param("id");
      try {
        const body = (await c.req.json()) as Omit<ParsedUpload, "thumbnail"> & {
          thumbnail: { width: number; height: number; jpeg: string } | null;
        };
        const parsed: ParsedUpload = {
          ...body,
          thumbnail: body.thumbnail
            ? { ...body.thumbnail, jpeg: base64ToBytes(body.thumbnail.jpeg) }
            : null,
        };
        const result = saveParsed(db, id, parsed);
        console.log(
          `[parser] ${id} ${result.status}`,
          result.status === "completed" ? `(${result.pageCount} pages)` : "",
        );
      } catch (error) {
        console.error("[parser] save failed", id, error);
        markFailed(db, id, PROCESSING_FAILED);
      } finally {
        queue.finished(id);
      }
      return c.body(null, 204);
    })
    .post("/failed/:id", async (c) => {
      const id = c.req.param("id");
      const { name } = (await c.req.json().catch(() => ({}))) as { name?: string };
      console.warn("[parser] failed", id, name);
      markFailed(db, id, parseFailureMessage(name ?? ""));
      queue.finished(id);
      return c.body(null, 204);
    });

  const core = createLocalApi({ db, platform, enqueue: (id) => queue.enqueue(id), ...api });

  return new Hono()
    .use("/api/*", async (c, next) => {
      if (!hasKey(c.req.header("cookie"))) return c.json({ error: "Not allowed" }, 403);
      return next();
    })
    .route("/api/_parser", parser)
    .route("/", core)
    .all("/api/*", (c) => c.json({ error: "Not found" }, 404))
    .get("*", (c) => {
      const given = c.req.query("key");
      if (given !== undefined) {
        if (!safeEqual(given, key)) return c.text("Not allowed", 403);
        return c.body(null, 302, {
          Location: c.req.path,
          "Set-Cookie": `${COOKIE}=${key}; Path=/; HttpOnly; SameSite=Strict`,
          "Cache-Control": "no-store",
        });
      }
      // The parser page shares memory between its workers: that needs
      // cross-origin isolation (a no-op where the WebView doesn't support it).
      const isolated: Record<string, string> = c.req.path.startsWith("/_parser")
        ? {
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Embedder-Policy": "require-corp",
          }
        : {};
      return serveStatic(rendererRoot(), c.req.path, exists, isolated);
    });
}

/** A fresh per-launch key for the page's cookie. */
export function newPageKey(platform: Pick<Platform, "randomBytes">) {
  return bytesToBase64(platform.randomBytes(24), true);
}
