/**
 * Bundle the Electron side into `dist/`: the main process, the parser
 * utility process and its page-parsing worker threads. pdf.js and the
 * canvas binding stay external (loaded from node_modules at run time).
 */
const root = new URL("..", import.meta.url).pathname;
const external = ["electron", "pdfjs-dist", "@napi-rs/canvas"];

const entries = [
  { entry: "src/main/index.ts", name: "main" },
  { entry: "src/parser/index.ts", name: "parser" },
  { entry: "../pdf-reader/src/worker.ts", name: "parser-worker" },
];

for (const { entry, name } of entries) {
  const result = await Bun.build({
    entrypoints: [`${root}/${entry}`],
    outdir: `${root}/dist`,
    naming: `${name}.mjs`,
    target: "node",
    format: "esm",
    external,
    sourcemap: "linked",
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
}
console.log("Built dist/main.mjs, dist/parser.mjs, dist/parser-worker.mjs");
