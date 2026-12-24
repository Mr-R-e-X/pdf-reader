/**
 * Build installers for one platform: `bun scripts/package.ts <target>`.
 *
 *   mac       .dmg for the Mac's own architecture (run on macOS)
 *   win       NSIS .exe installer (run on Windows)
 *   linux     .AppImage, runs on any distro
 *   deb       .deb for Debian, Ubuntu, Mint, Pop!_OS
 *   arch      .pacman for Arch, Manjaro, EndeavourOS
 *   all-linux AppImage, deb and pacman in one go
 *
 * Build each one on its own OS: the canvas binding (@napi-rs/canvas) ships a
 * prebuilt binary per platform, and only the current one is installed.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const targets = {
  mac: ["--mac", "dmg"],
  win: ["--win", "nsis"],
  linux: ["--linux", "AppImage"],
  deb: ["--linux", "deb"],
  arch: ["--linux", "pacman"],
  "all-linux": ["--linux", "AppImage", "deb", "pacman"],
} as const;
type Target = keyof typeof targets;

// fileURLToPath, not .pathname: the latter is "/C:/..." on Windows.
const root = fileURLToPath(new URL("..", import.meta.url));
const target = process.argv[2] as Target | undefined;

if (!target || !(target in targets)) {
  console.error(`Usage: bun scripts/package.ts <${Object.keys(targets).join("|")}>`);
  process.exit(1);
}

const hostFor: Partial<Record<Target, NodeJS.Platform>> = { mac: "darwin", win: "win32" };
const needed = hostFor[target] ?? "linux";
if (process.platform !== needed) {
  console.error(
    `"${target}" must be built on ${needed}, not ${process.platform}: the native canvas binding is per platform.`,
  );
  process.exit(1);
}

// The pacman target packs its metadata with bsdtar (libarchive).
if ((target === "arch" || target === "all-linux") && !Bun.which("bsdtar")) {
  console.error(
    "Building the Arch package needs bsdtar: sudo pacman -S libarchive (Arch) or sudo apt install libarchive-tools (Debian/Ubuntu).",
  );
  process.exit(1);
}

async function run(cmd: string[], cwd = root) {
  console.log(`\n$ ${cmd.join(" ")}`);
  const proc = Bun.spawn(cmd, { cwd, stdio: ["inherit", "inherit", "inherit"] });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

// Renderer (client's desktop build), then main/parser bundles, then installers.
await run(["bun", "run", "build:desktop"], join(root, "..", "client"));
await run(["bun", "scripts/build.ts"]);
await run(["bunx", "electron-builder", "--config", "electron-builder.yml", ...targets[target]]);

console.log(`\nDone. Installers are in ${join(root, "release")}`);
