/**
 * Work on the phone app with live reload, no Android tools needed here:
 *   bun run mobile:dev
 *
 * Install the development build on the phone first (`bun run mobile:build:dev`,
 * once, and again only after a native change). Then this builds the pages and
 * starts Metro: open Margin on the phone and scan the QR code shown here
 * (phone and computer on the same Wi-Fi). Code in apps/mobile/src reloads live.
 * After changing the client or the parser, stop this and run it again.
 */
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
for (const cmd of [
  ["bun", "scripts/build-assets.ts"],
  ["bunx", "expo", "start", "--dev-client", ...process.argv.slice(2)],
]) {
  const result = Bun.spawnSync(cmd, { cwd: root, stdio: ["inherit", "inherit", "inherit"] });
  if (result.exitCode !== 0) process.exit(result.exitCode ?? 1);
}
