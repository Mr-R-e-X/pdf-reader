/**
 * The desktop app's build: a static SPA in `dist-desktop/client`.
 *
 * TanStack Start's prerender step always loads the server from `dist/`, so
 * the build runs there and is then moved aside (leaving `dist/` to the web).
 */
import { rmSync, renameSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
rmSync(`${root}/dist`, { recursive: true, force: true });
// Bun loads `.env` (the web's API URL) into this process; variables already
// in the environment would win over `.env.desktop`, so leave them out.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("VITE_")),
);
const build = Bun.spawnSync(["bunx", "vite", "build", "--mode", "desktop"], {
  cwd: root,
  env,
  stdio: ["inherit", "inherit", "inherit"],
});
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
rmSync(`${root}/dist-desktop`, { recursive: true, force: true });
renameSync(`${root}/dist`, `${root}/dist-desktop`);
console.log("Desktop build: dist-desktop/client");
