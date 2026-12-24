// Sign local release builds with apps/mobile/credentials/release.keystore
// (made by scripts/build-apk.ts on the first build, never committed), so an
// APK built later can update one already installed. EAS builds sign with
// EAS's own keystore and ignore this.
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "// margin: release signing";

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;
    const props = `
${MARKER}
def marginSigning = new Properties()
def marginSigningFile = new File(projectDir, "../../credentials/signing.properties")
if (marginSigningFile.exists()) marginSigningFile.withInputStream { marginSigning.load(it) }
`;
    gradle = gradle.replace(/^android \{/m, `${props}\nandroid {`);
    gradle = gradle.replace(
      /signingConfigs \{\n(\s*)debug \{/,
      (match, indent) => `signingConfigs {
${indent}release {
${indent}    if (marginSigning["storeFile"]) {
${indent}        storeFile new File(marginSigningFile.parentFile, marginSigning["storeFile"])
${indent}        storePassword marginSigning["storePassword"]
${indent}        keyAlias marginSigning["keyAlias"]
${indent}        keyPassword marginSigning["keyPassword"]
${indent}    }
${indent}}
${indent}debug {`,
    );
    // The template signs release with the debug key; use ours when there is one.
    gradle = gradle.replace(
      /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig marginSigning["storeFile"] ? signingConfigs.release : signingConfigs.debug`,
    );
    cfg.modResults.contents = gradle;
    return cfg;
  });
};
