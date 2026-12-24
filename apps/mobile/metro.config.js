// Metro for a Bun workspace: Expo's defaults find the workspace packages
// (@pdf-reader/local-core, @pdf-reader/shared). The renderer ships as a zip.
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push("zip");
// Workspace packages import each other with explicit .ts extensions.
config.resolver.sourceExts = Array.from(
  new Set([...config.resolver.sourceExts, "ts", "tsx", "mjs"]),
);
config.resolver.unstable_enablePackageExports = true;
module.exports = config;
