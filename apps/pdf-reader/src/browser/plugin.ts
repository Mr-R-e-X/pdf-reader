import type { BunPlugin } from "bun";

const here = new URL(".", import.meta.url).pathname;

/**
 * Bun.build plugin that bundles the parser for a browser: pdf.js's browser
 * setup, OffscreenCanvas for @napi-rs/canvas, and stubs for the Node
 * modules pool.ts and worker.ts import. Used by the phone app's parser page.
 */
export const browserParserPlugin: BunPlugin = {
  name: "pdf-reader-browser",
  setup(build) {
    build.onResolve({ filter: /^@napi-rs\/canvas$/ }, () => ({ path: `${here}canvas.ts` }));
    build.onResolve({ filter: /^node:os$/ }, () => ({ path: `${here}node-os.ts` }));
    build.onResolve({ filter: /^node:worker_threads$/ }, () => ({
      path: `${here}node-worker-threads.ts`,
    }));
    build.onResolve({ filter: /^\.\/pdfjs\.ts$/ }, (args) =>
      args.importer.includes("/pdf-reader/src/") && !args.importer.includes("/browser/")
        ? { path: `${here}pdfjs.ts` }
        : undefined,
    );
  },
};
