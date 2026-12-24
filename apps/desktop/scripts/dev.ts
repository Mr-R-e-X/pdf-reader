/**
 * Dev: the client's Vite dev server in desktop mode (hot reload) plus
 * Electron pointed at it. The local API still answers on margin://app/api.
 */
import { electronPath, sandboxArgs } from "./electron.ts";

const root = new URL("..", import.meta.url).pathname;
const DEV_URL = "http://localhost:5174";

const build = Bun.spawnSync(["bun", "scripts/build.ts"], {
  cwd: root,
  stdio: ["inherit", "inherit", "inherit"],
});
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);

const vite = Bun.spawn(["bun", "run", "dev:desktop"], {
  cwd: `${root}/../client`,
  stdio: ["inherit", "inherit", "inherit"],
});

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(DEV_URL);
      return;
    } catch {
      await Bun.sleep(500);
    }
  }
  throw new Error(`Vite didn't start on ${DEV_URL}`);
}

await waitForServer();
const electron = Bun.spawn([electronPath, ".", ...sandboxArgs(), ...process.argv.slice(2)], {
  cwd: root,
  stdio: ["inherit", "inherit", "inherit"],
  env: { ...process.env, MARGIN_DEV_URL: DEV_URL },
});

const stop = () => {
  vite.kill();
  electron.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
const code = await electron.exited;
vite.kill();
process.exit(code);
