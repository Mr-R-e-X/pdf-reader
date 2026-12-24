/** Find the Android SDK, a JDK and adb, or say exactly how to get them. */
import { existsSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";

export function androidHome(): string {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    join(homedir(), "Android", "Sdk"), // Linux, Android Studio's default
    join(homedir(), "Library", "Android", "sdk"), // macOS
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Android", "Sdk"), // Windows
  ].filter(Boolean) as string[];
  const found = candidates.find(
    (dir) => existsSync(join(dir, "platform-tools")) || existsSync(join(dir, "cmdline-tools")),
  );
  if (!found) {
    fail(`No Android SDK found. Install it once:

  1. Download "Command line tools only" from https://developer.android.com/studio#command-line-tools-only
  2. Unzip it so this exists: ~/Android/Sdk/cmdline-tools/latest/bin/sdkmanager
  3. Run:
       export ANDROID_HOME=~/Android/Sdk
       yes | $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --licenses
       $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager "platform-tools"

Gradle downloads the platform, build tools and NDK it needs on the first build.
(Or install Android Studio, which does all of this.)`);
  }
  return found;
}

export function checkJava() {
  const java = Bun.spawnSync(["java", "-version"], { stderr: "pipe", stdout: "pipe" });
  const text = `${java.stderr.toString()}${java.stdout.toString()}`;
  const version = Number(/version "(\d+)/.exec(text)?.[1] ?? 0);
  if (java.exitCode !== 0 || version < 17) {
    fail(`Building Android needs Java 17 or newer${version ? ` (found ${version})` : ""}.
Install one, e.g. "sudo apt install openjdk-21-jdk", "brew install openjdk@21", or Android Studio's bundled JDK (set JAVA_HOME to it).`);
  }
  return version;
}

export function adb(home = androidHome()) {
  const bin = join(home, "platform-tools", platform() === "win32" ? "adb.exe" : "adb");
  if (!existsSync(bin))
    fail(
      `adb isn't installed. Run: ${join(home, "cmdline-tools", "latest", "bin", "sdkmanager")} "platform-tools"`,
    );
  return bin;
}

export function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}
