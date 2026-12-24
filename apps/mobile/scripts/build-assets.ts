/**
 * Build what the app's WebViews load, as one zip the app unpacks on first
 * launch (src/renderer.ts):
 *
 *   assets/renderer.zip   the client's mobile build, plus `_parser/`: the
 *                         PDF parser bundled for the browser, pdf.js's worker,
 *                         fonts and character maps
 *   assets/renderer.json  { hash }, so a new build replaces the old pages
 *
 * `--skip-client` reuses apps/client/dist-mobile (quicker while working on
 * the parser).
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { browserParserPlugin } from "@pdf-reader/pdf-reader/browser-plugin";
import { zipSync } from "fflate";

const here = fileURLToPath(new URL("..", import.meta.url));
const client = join(here, "..", "client");
const staging = join(here, "build", "renderer");
const assets = join(here, "assets");

if (!process.argv.includes("--skip-client")) {
  const build = Bun.spawnSync(["bun", "run", "build:mobile"], {
    cwd: client,
    stdio: ["inherit", "inherit", "inherit"],
  });
  if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
}
const clientBuild = join(client, "dist-mobile", "client");
if (!existsSync(join(clientBuild, "index.html"))) {
  console.error(`No client build at ${clientBuild}. Run without --skip-client.`);
  process.exit(1);
}

rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
cpSync(clientBuild, staging, { recursive: true });

// The parser page.
const parserOut = join(staging, "_parser");
mkdirSync(parserOut, { recursive: true });
const result = await Bun.build({
  entrypoints: [join(here, "parser", "parser.ts"), join(here, "parser", "parser-worker.ts")],
  outdir: parserOut,
  target: "browser",
  format: "esm",
  splitting: false,
  minify: true,
  naming: "[name].js",
  plugins: [browserParserPlugin],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
cpSync(join(here, "parser", "index.html"), join(parserOut, "index.html"));

const pdfjs = dirname(Bun.resolveSync("pdfjs-dist/package.json", here));
cpSync(join(pdfjs, "legacy", "build", "pdf.worker.min.mjs"), join(parserOut, "pdf.worker.mjs"));
cpSync(join(pdfjs, "standard_fonts"), join(parserOut, "standard_fonts"), { recursive: true });
cpSync(join(pdfjs, "cmaps"), join(parserOut, "cmaps"), { recursive: true });

// Zip it (fflate: the same on every OS, no zip tool needed).
const files: Record<string, Uint8Array> = {};
const walk = (dir: string) => {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files[relative(staging, path).split("\\").join("/")] = new Uint8Array(readFileSync(path));
  }
};
walk(staging);
const zip = zipSync(files, { level: 6, mtime: new Date("2020-01-01") });
const hash = createHash("sha256").update(zip).digest("hex").slice(0, 16);
mkdirSync(assets, { recursive: true });
writeFileSync(join(assets, "renderer.zip"), zip);
writeFileSync(
  join(assets, "renderer.json"),
  JSON.stringify({ hash, builtAt: new Date().toISOString() }, null, 2) + "\n",
);
console.log(
  `Renderer: ${Object.keys(files).length} files, ${(zip.byteLength / 1024 / 1024).toFixed(1)} MB → assets/renderer.zip (${hash})`,
);
