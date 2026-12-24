import type { ConfigContext, ExpoConfig } from "expo/config";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pkg from "./package.json";

/**
 * Margin for phones. Android is built and shipped as an APK (see README);
 * the iOS settings are here for when it's built (needs a Mac or EAS).
 */
export default ({ config, projectRoot }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Margin",
  slug: "margin",
  version: pkg.version,
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  backgroundColor: "#F2EBDD",
  scheme: "margin",
  assetBundlePatterns: ["assets/*"],
  android: {
    package: "app.margin.reader",
    versionCode: versionCode(pkg.version),
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#F2EBDD",
    },
    permissions: [
      "android.permission.CAMERA",
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
      "android.permission.ACCESS_WIFI_STATE",
    ],
    blockedPermissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ],
    intentFilters: [
      // "Open with Margin" for PDFs in Files, Drive, a browser's downloads…
      {
        action: "VIEW",
        category: ["DEFAULT", "BROWSABLE"],
        data: [
          { scheme: "content", mimeType: "application/pdf" },
          { scheme: "file", mimeType: "application/pdf" },
        ],
      },
      // "Share → Margin" from any app.
      { action: "SEND", category: ["DEFAULT"], data: [{ mimeType: "application/pdf" }] },
      { action: "SEND_MULTIPLE", category: ["DEFAULT"], data: [{ mimeType: "application/pdf" }] },
    ],
  },
  ios: {
    bundleIdentifier: "app.margin.reader",
    buildNumber: String(versionCode(pkg.version)),
    supportsTablet: true,
    infoPlist: {
      NSCameraUsageDescription:
        "Margin uses the camera to scan share codes from your other devices.",
      NSLocalNetworkUsageDescription:
        "Margin shares PDFs with your other devices on the same Wi‑Fi.",
      NSBonjourServices: ["_http._tcp"],
      LSSupportsOpeningDocumentsInPlace: false,
      UIFileSharingEnabled: false,
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: "PDF",
          LSHandlerRank: "Alternate",
          LSItemContentTypes: ["com.adobe.pdf"],
        },
      ],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  // tsconfig.json's `paths` only point the type checker at @types/react; Metro
  // must not resolve `react` through them.
  experiments: { tsconfigPaths: false },
  plugins: [
    [
      "expo-splash-screen",
      {
        image: "./assets/splash.png",
        imageWidth: 160,
        resizeMode: "contain",
        backgroundColor: "#F2EBDD",
      },
    ],
    "expo-asset",
    "expo-sqlite",
    "expo-sharing",
    "expo-status-bar",
    [
      "expo-camera",
      {
        cameraPermission: "Margin uses the camera to scan share codes from your other devices.",
        microphonePermission: false,
        recordAudioAndroid: false,
        barcodeScannerEnabled: true,
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          // The page talks to the app's own server over http://127.0.0.1, and
          // to other devices over http on the local network.
          usesCleartextTraffic: true,
          // One APK for every phone: 64-bit ARM, older 32-bit ARM, and x86_64 emulators.
          buildArchs: ["arm64-v8a", "armeabi-v7a", "x86_64"],
        },
      },
    ],
    "./plugins/with-release-signing",
  ],
  extra: { eas: easProject(projectRoot) },
});

/**
 * The EAS project the cloud builds use, saved by scripts/eas-build.ts the first
 * time (an app.config.ts can't be written to by `eas init`). Not a secret.
 */
function easProject(projectRoot: string) {
  const file = join(projectRoot, "eas-project.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as { projectId: string };
  return process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined;
}

/** 1.2.3 → 10203: Android needs a growing integer per release. */
function versionCode(version: string) {
  const [major = 0, minor = 0, patch = 0] = version
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  return major * 10000 + minor * 100 + patch;
}
