/**
 * Install the installer that `scripts/package.ts` built: `bun scripts/install.ts <target>`.
 *
 *   mac    copy Margin.app into /Applications
 *   win    run the NSIS installer silently (per-user, no admin)
 *   linux  copy the AppImage to ~/Applications and add a launcher entry
 *   deb    sudo apt install the .deb
 *   arch   sudo pacman -U the .pacman package
 *
 * With no target it picks one from the current OS (and, on Linux, the
 * package manager it finds).
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const release = join(root, "release");
const { version } = (await Bun.file(join(root, "package.json")).json()) as { version: string };

type Target = "mac" | "win" | "linux" | "deb" | "arch";
const targets: Target[] = ["mac", "win", "linux", "deb", "arch"];

function detect(): Target {
  if (process.platform === "darwin") return "mac";
  if (process.platform === "win32") return "win";
  if (Bun.which("pacman")) return "arch";
  if (Bun.which("apt") || Bun.which("dpkg")) return "deb";
  return "linux";
}

const target = (process.argv[2] ?? detect()) as Target;
if (!targets.includes(target)) {
  console.error(`Usage: bun scripts/install.ts [${targets.join("|")}]`);
  process.exit(1);
}

/** The built file in release/ for this version that ends with `suffix`. */
function artifact(suffix: string): string {
  const name = existsSync(release)
    ? readdirSync(release).find((f) => f.startsWith(`Margin-${version}`) && f.endsWith(suffix))
    : undefined;
  if (!name) {
    console.error(
      `No Margin-${version}*${suffix} in ${release}. Build it first: bun run package:${target}`,
    );
    process.exit(1);
  }
  return join(release, name);
}

async function run(cmd: string[]) {
  console.log(`$ ${cmd.join(" ")}`);
  const code = await Bun.spawn(cmd, { stdio: ["inherit", "inherit", "inherit"] }).exited;
  if (code !== 0) process.exit(code);
}

switch (target) {
  case "mac": {
    // electron-builder leaves the unpacked app in release/mac or release/mac-arm64.
    const dir = ["mac-arm64", "mac", "mac-universal"]
      .map((d) => join(release, d, "Margin.app"))
      .find(existsSync);
    if (!dir) {
      console.error(`No Margin.app under ${release}. Build it first: bun run package:mac`);
      process.exit(1);
    }
    await run(["rm", "-rf", "/Applications/Margin.app"]);
    await run(["ditto", dir, "/Applications/Margin.app"]);
    console.log("Installed /Applications/Margin.app");
    break;
  }
  case "win":
    // /S: silent install into %LOCALAPPDATA%\Programs\Margin, with Start menu and desktop shortcuts.
    await run([artifact(".exe"), "/S"]);
    console.log("Installed Margin. Find it in the Start menu.");
    break;
  case "deb":
    // apt (not dpkg -i) so missing dependencies are pulled in.
    await run(["sudo", "apt", "install", "-y", artifact(".deb")]);
    console.log("Installed. Launch it from your app menu or run: margin");
    break;
  case "arch":
    await run(["sudo", "pacman", "-U", artifact(".pacman")]);
    console.log("Installed. Launch it from your app menu or run: margin");
    break;
  case "linux": {
    const appsDir = join(homedir(), "Applications");
    const dest = join(appsDir, "Margin.AppImage");
    mkdirSync(appsDir, { recursive: true });
    copyFileSync(artifact(".AppImage"), dest);
    chmodSync(dest, 0o755);
    const entries = join(homedir(), ".local", "share", "applications");
    mkdirSync(entries, { recursive: true });
    writeFileSync(
      join(entries, "margin.desktop"),
      [
        "[Desktop Entry]",
        "Name=Margin",
        "Comment=A quiet place to read",
        `Exec="${dest}" %U`,
        "Terminal=false",
        "Type=Application",
        "Categories=Office;",
        "MimeType=application/pdf;",
        "StartupWMClass=margin",
        "",
      ].join("\n"),
    );
    console.log(`Installed ${dest} and added Margin to your app menu.`);
    break;
  }
}
