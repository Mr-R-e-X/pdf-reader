/** Run the built app (client from ../client/dist-desktop) without packaging it. */
import { electronPath, sandboxArgs } from "./electron.ts";

const root = new URL("..", import.meta.url).pathname;
const electron = Bun.spawn([electronPath, ".", ...sandboxArgs(), ...process.argv.slice(2)], {
  cwd: root,
  stdio: ["inherit", "inherit", "inherit"],
});
process.exit(await electron.exited);
