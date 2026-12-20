/**
 * Where the Electron binary is, and the flags it needs on this machine.
 *
 * Ubuntu 23.10+ (AppArmor `apparmor_restrict_unprivileged_userns`) blocks the
 * user namespaces Chromium's sandbox uses, for any binary without an AppArmor
 * profile, like the Electron inside node_modules. Chromium then needs its
 * setuid helper (`chrome-sandbox`, owned by root, mode 4755), which a package
 * install never sets up, and aborts. In that one case, local runs go without
 * the sandbox (they only load this app's own code); the message says how to
 * keep it instead. Installed builds (.deb) set the helper up themselves.
 */
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

export const electronPath = (await import("electron")).default as unknown as string;

export function sandboxArgs(): string[] {
  if (process.platform !== "linux") return [];
  if (readSysctl("kernel/apparmor_restrict_unprivileged_userns") !== "1") return [];
  const helper = join(dirname(electronPath), "chrome-sandbox");
  try {
    const { uid, mode } = statSync(helper);
    if (uid === 0 && (mode & 0o4755) === 0o4755) return [];
  } catch {
    // No helper: same as unusable.
  }
  console.warn(
    [
      "[electron] This system restricts user namespaces (AppArmor), and Electron's sandbox",
      "  helper isn't set up, so Margin runs without Chromium's sandbox in development.",
      "  To keep the sandbox, run once (again after reinstalling Electron):",
      `    sudo chown root:root ${helper} && sudo chmod 4755 ${helper}`,
    ].join("\n"),
  );
  return ["--no-sandbox"];
}

function readSysctl(name: string): string | null {
  try {
    return readFileSync(`/proc/sys/${name}`, "utf8").trim();
  } catch {
    return null;
  }
}
