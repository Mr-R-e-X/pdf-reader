/**
 * Build an installable APK on this machine:
 *   bun run mobile:build:apk:local  →  apps/mobile/release/Margin-<version>.apk
 *
 * Optional: needs the Android SDK and Java 17+ here. `bun run mobile:build:apk`
 * builds the same APK on EAS instead, with nothing installed.
 *
 * 1. the pages (client mobile build + parser) into assets/renderer.zip
 * 2. `expo prebuild` writes the native Android project (android/, not committed)
 * 3. Gradle builds and signs a release APK
 *
 * Signed with apps/mobile/credentials/release.keystore, made on the first
 * build. Keep it (and signing.properties) safe: an APK signed with another
 * key can't update one already installed.
 *
 * `--debug` builds a debug APK instead (quicker; needs Metro for JS).
 */
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { androidHome, checkJava, fail } from "./android-env";

const root = fileURLToPath(new URL("..", import.meta.url));
const debug = process.argv.includes("--debug");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
};

const sdk = androidHome();
const java = checkJava();
console.log(`Android SDK: ${sdk} · Java ${java}`);
const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, NODE_ENV: "production" };

function run(cmd: string[], cwd = root) {
  console.log(`\n$ ${cmd.join(" ")}`);
  const result = Bun.spawnSync(cmd, { cwd, env, stdio: ["inherit", "inherit", "inherit"] });
  if (result.exitCode !== 0) fail(`Failed: ${cmd.join(" ")}`);
}

run(["bun", "scripts/build-assets.ts"]);
ensureKeystore();
run(["bunx", "expo", "prebuild", "--platform", "android", "--clean", "--no-install"]);

const gradlew = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
run([gradlew, debug ? "assembleDebug" : "assembleRelease", "--no-daemon"], join(root, "android"));

const variant = debug ? "debug" : "release";
const built = join(
  root,
  "android",
  "app",
  "build",
  "outputs",
  "apk",
  variant,
  `app-${variant}.apk`,
);
if (!existsSync(built)) fail(`Gradle finished but there's no APK at ${built}`);
mkdirSync(join(root, "release"), { recursive: true });
const out = join(root, "release", `Margin-${version}${debug ? "-debug" : ""}.apk`);
copyFileSync(built, out);
const mb = (readFileSync(out).byteLength / 1024 / 1024).toFixed(1);
console.log(`\nAPK: ${out} (${mb} MB)\nSend it to the phone and open it there to install.`);

/** A release key for this machine's builds, made once (never committed). */
function ensureKeystore() {
  const dir = join(root, "credentials");
  const props = join(dir, "signing.properties");
  if (existsSync(props)) return;
  mkdirSync(dir, { recursive: true });
  const password = randomBytes(18).toString("base64url");
  const keytool = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "keytool") : "keytool";
  run(
    [
      keytool,
      "-genkeypair",
      "-v",
      "-keystore",
      join(dir, "release.keystore"),
      "-alias",
      "margin",
      "-keyalg",
      "RSA",
      "-keysize",
      "4096",
      "-validity",
      "10000",
      "-storepass",
      password,
      "-keypass",
      password,
      "-dname",
      "CN=Margin, O=Margin",
    ],
    dir,
  );
  writeFileSync(
    props,
    `# Release signing for local APK builds (see scripts/build-apk.ts). Back this folder up.\nstoreFile=release.keystore\nstorePassword=${password}\nkeyAlias=margin\nkeyPassword=${password}\n`,
  );
  console.log(
    `\nMade a release key in ${dir}. Back it up: later APKs must be signed with it to update this one.`,
  );
}
