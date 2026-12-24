/**
 * The phone's PDF parser: a page the app keeps open off screen (App.tsx).
 * It asks the app's server for the next upload, parses it with the same
 * parser as desktop (@pdf-reader/pdf-reader, built for the browser), and
 * posts the result back; the app saves it (local-core saveParsed).
 */
import { parseForReading, setParserWorkerUrl } from "@pdf-reader/pdf-reader";

setParserWorkerUrl(new URL("./parser-worker.js", import.meta.url));

/** Phones have less memory than computers: a few workers, each with its own copy. */
const CONCURRENCY = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));

function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

async function post(path: string, body: unknown) {
  await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function parseOne(id: string) {
  const started = performance.now();
  try {
    const res = await fetch(`/api/_parser/pdf/${id}`);
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { name: "MissingFile" });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const parsed = await parseForReading(bytes, { concurrency: CONCURRENCY });
    await post(`/api/_parser/result/${id}`, {
      ...parsed,
      thumbnail: parsed.thumbnail
        ? {
            width: parsed.thumbnail.width,
            height: parsed.thumbnail.height,
            jpeg: toBase64(parsed.thumbnail.jpeg),
          }
        : null,
    });
    console.log(
      `[parser] ${id} in ${Math.round(performance.now() - started)} ms (${parsed.pageCount} pages)`,
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    console.warn("[parser] failed", id, error);
    await post(`/api/_parser/failed/${id}`, { name }).catch(() => {});
  }
}

async function loop() {
  for (;;) {
    try {
      const res = await fetch("/api/_parser/next", { cache: "no-store" });
      if (res.status === 200) {
        const { id } = (await res.json()) as { id: string };
        await parseOne(id);
      } else if (res.status !== 204) {
        await new Promise((r) => setTimeout(r, 2000));
      }
    } catch {
      // The app's server is restarting (or the app is in the background).
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

void loop();
