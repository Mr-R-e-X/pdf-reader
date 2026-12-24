/**
 * The desktop or phone app's build: a static SPA in `dist-desktop/client`
 * (`bun scripts/build-desktop.ts`) or `dist-mobile/client` (`… mobile`).
 *
 * TanStack Start's prerender step always loads the server from `dist/`, so
 * the build runs there and is then moved aside (leaving `dist/` to the web).
 */
import { rmSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// fileURLToPath, not .pathname: that stays percent-encoded (spaces become %20).
const root = fileURLToPath(new URL("..", import.meta.url));
const mode = process.argv[2] === "mobile" ? "mobile" : "desktop";
const out = `dist-${mode}`;
rmSync(join(root, "dist"), { recursive: true, force: true });
// Bun loads `.env` (the web's API URL) into this process; variables already
// in the environment would win over `.env.desktop` / `.env.mobile`, so leave them out.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("VITE_")),
);
const build = Bun.spawnSync(["bunx", "vite", "build", "--mode", mode], {
  cwd: root,
  env,
  stdio: ["inherit", "inherit", "inherit"],
});
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
rmSync(join(root, out), { recursive: true, force: true });
renameSync(join(root, "dist"), join(root, out));
console.log(`${mode === "mobile" ? "Phone" : "Desktop"} build: ${out}/client`);
