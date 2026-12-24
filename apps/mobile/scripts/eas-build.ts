/**
 * Build the Android app on Expo's servers (EAS). Nothing Android is needed on
 * this machine.
 *
 *   bun run mobile:build:apk   release APK to hand out  →  release/Margin-<version>.apk
 *   bun run mobile:build:dev   development build (Expo Go for this app: it
 *                              loads the JS from `bun run mobile:dev`)
 *                                                      →  release/Margin-<version>-dev.apk
 *
 * Needs a free Expo account: run `bunx eas-cli login` once. The first build
 * creates the EAS project (saved in eas-project.json, commit it) and asks to
 * make a signing key, which EAS keeps. EAS builds the pages itself, in the
 * `eas-build-post-install` script.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dev = process.argv.includes("--dev");
const profile = dev ? "development" : "apk";
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version: string;
};
const eas = ["bunx", "eas-cli@latest"];

function fail(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}

function run(args: string[], pipe = false) {
  return Bun.spawnSync([...eas, ...args], {
    cwd: root,
    stdin: "inherit",
    stdout: pipe ? "pipe" : "inherit",
    stderr: pipe ? "pipe" : "inherit",
  });
}

const who = run(["whoami"], true);
if (who.exitCode !== 0)
  fail("Not logged in to Expo. Run this once, then try again:\n  bunx eas-cli login");
const account =
  String(who.stdout ?? "")
    .trim()
    .split("\n")[0] ?? "";
console.log(`Expo account: ${account}`);

// app.config.ts is code, so `eas init` can't write the project ID into it: keep
// it in eas-project.json, which app.config.ts reads.
const projectFile = join(root, "eas-project.json");
if (!existsSync(projectFile)) {
  console.log("Creating the EAS project…");
  const init = run(["init", "--force", "--non-interactive"], true);
  const said = `${String(init.stdout ?? "")}\n${String(init.stderr ?? "")}`;
  const projectId = said.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  )?.[0];
  if (!projectId) {
    console.error(said);
    fail(
      'Couldn\'t create the EAS project. Run `bunx eas-cli init` in apps/mobile, then save the project ID it prints as apps/mobile/eas-project.json: {"projectId": "<id>"}',
    );
  }
  writeFileSync(projectFile, `${JSON.stringify({ projectId }, null, 2)}\n`);
  console.log(`EAS project ${projectId} (saved in eas-project.json; commit it).`);
}

console.log(`\nBuilding on EAS (${profile}). This takes about 10–20 minutes…`);
const build = Bun.spawnSync(
  [...eas, "build", "--platform", "android", "--profile", profile, "--wait", "--json"],
  { cwd: root, stdin: "inherit", stdout: "pipe", stderr: "inherit" },
);
if (build.exitCode !== 0)
  fail("The EAS build failed (see above, or the build's page on expo.dev).");
const [result] = JSON.parse(build.stdout.toString()) as Array<{
  id?: string;
  artifacts?: { applicationArchiveUrl?: string; buildUrl?: string };
}>;
const url = result?.artifacts?.applicationArchiveUrl ?? result?.artifacts?.buildUrl;
if (!url) fail("EAS didn't return an APK link.");

const res = await fetch(url);
if (!res.ok) fail(`Couldn't download the APK (HTTP ${res.status}): ${url}`);
mkdirSync(join(root, "release"), { recursive: true });
const out = join(root, "release", `Margin-${version}${dev ? "-dev" : ""}.apk`);
writeFileSync(out, new Uint8Array(await res.arrayBuffer()));

const page =
  result?.id && account
    ? `https://expo.dev/accounts/${account}/projects/margin/builds/${result.id}`
    : null;
console.log(`
APK: ${out}
Download link: ${url}${page ? `\nBuild page (shows a QR code to install from the phone): ${page}` : ""}
${dev ? "\nInstall it on the phone once, then run: bun run mobile:dev" : ""}`);
