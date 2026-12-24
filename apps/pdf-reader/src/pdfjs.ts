import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

// Point at the shipped worker so pdf.js can fall back to its fake-worker
// path under Bun (real Workers are flaky; the fake worker still needs a src).
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
).href;

export { pdfjs };

/** Extra `getDocument` options for this environment (none under Node). */
export const pdfjsOptions: Record<string, unknown> = {};

export type PdfjsDocument = Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
export type PdfjsPage = Awaited<ReturnType<PdfjsDocument["getPage"]>>;
