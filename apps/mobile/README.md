# Margin for phones

The same reader as the desktop app: library, folders, reader, highlights,
bookmarks, notebook and stats, with the library on the phone. Android is
built and shipped as an APK; iOS settings are in place for later (see the
end of this file).

PDFs move between devices on the same Wi‑Fi or hotspot, straight from one
device to the other:

- **Receive** from a computer (its **Share to phone** window) or another phone
  (**Share & receive → Share**): scan the code, pick PDFs.
- **Send** PDFs from the phone to a computer or another phone the same way.
- **Share** this phone's PDFs: it shows a code for the other device to scan.
- **Share file…** on a PDF hands it to any app (WhatsApp, Drive, email…).
- **Open with Margin** / **Share → Margin** from any app adds the PDF.

All commands run from the repository root.

## Builds run on Expo (EAS)

Builds run on Expo's servers (EAS), so this machine needs no Android Studio,
SDK or Java. You need a free Expo account. Log in once:

```bash
bunx eas-cli login
```

| Command                          | What it does                                                         |
| -------------------------------- | -------------------------------------------------------------------- |
| `bun run mobile:build:apk`       | Release APK to hand out → `apps/mobile/release/Margin-<version>.apk` |
| `bun run mobile:build:dev`       | Development build for live reload → `Margin-<version>-dev.apk`       |
| `bun run mobile:dev`             | Builds the pages and starts Metro for the development build          |
| `bun run mobile:build:apk:local` | Release APK built on this machine (optional, needs the Android SDK)  |

A build takes about 10–20 minutes. Each one prints a download link, and the
build's page on expo.dev shows a QR code: open either on a phone to install.
Android asks once to allow **Install unknown apps** for the browser or app
the APK was opened from. One APK works on every phone (64-bit and 32-bit ARM,
x86_64).

The first build creates the EAS project and saves its ID in
`apps/mobile/eas-project.json`; commit that file. EAS then offers to make a
signing key and keeps it. Every APK from EAS is signed with that key, so each
one updates the last.

### Why not Expo Go

Expo Go only contains Expo's own native code. Margin has native code of its
own: the server on the phone that the pages, the library API and Wi‑Fi
sharing all run on. So Expo Go can't open it. The development build is the
same idea as Expo Go, but with Margin's native code inside.

### Working on the app with live reload

1. `bun run mobile:build:dev`, then install that APK on the phone. Do this once,
   and again only after a native change (new native package, `app.config.ts`,
   `modules/`).
2. `bun run mobile:dev`. With the phone and computer on the same Wi‑Fi, open
   Margin on the phone and scan the QR code in the terminal (or type the URL).
   Changes in `apps/mobile/src` reload live. After changing the client or the
   parser, stop it and run it again: it rebuilds the pages.

Build the release APK and the development build from the same place (both
from EAS, or both locally). Each source signs with its own key, and Android
won't update an app signed with a different key. You'd have to uninstall
Margin first, and that deletes its library.

### Optional: build on this machine

`bun run mobile:build:apk:local` needs Java 17+ and the Android SDK (`~/Android/Sdk`,
or `$ANDROID_HOME`; the command-line tools are enough, no Android Studio).
The first local build makes a signing key in `apps/mobile/credentials/` (not
committed). Back that folder up: without it, later local APKs can't update
installed ones.

## How it works

The phone app is the desktop app's shape, on Android:

- **Pages**: the client (`apps/client`, `vite --mode mobile`) in a WebView,
  served by the app itself from `http://127.0.0.1:47821`.
- **Server**: a small HTTP server in Kotlin (`modules/margin-native`) hands
  each request to JS, which answers with the same Hono API as desktop
  (`@pdf-reader/local-core`) over SQLite (`expo-sqlite`). Files such as PDFs
  and page assets stream straight from disk. React Native's `Response`
  can't carry bytes, so the app runs Hono on its own small
  Request/Response (`src/server/web.ts`).
- **Parser**: the desktop's parser (`@pdf-reader/pdf-reader`) built for the
  browser, in a hidden WebView (`parser/`), using web workers and
  OffscreenCanvas. It gives the same output as desktop.
- **Sharing**: the share protocol in `local-core/src/share-app.ts`. The phone
  runs the same server as the desktop's **Share to phone**, and the same
  client (`remote.ts`) receives and sends.

`bun run --cwd apps/mobile assets` rebuilds the pages (client build plus
parser) into `assets/renderer.zip`, which the app unpacks on first launch.

## iOS (later)

`app.config.ts` already has the bundle id, camera and local-network
permissions, and PDF document types. Still to do: the Swift side of
`modules/margin-native` (the HTTP server and incoming files; it's a stub
now). Building needs a Mac with Xcode, or EAS (`eas.json` has an
`ios-adhoc` profile). Installing on iPhones needs an Apple Developer
account (ad-hoc builds for registered devices, or TestFlight). iOS has no
APK equivalent anyone can sideload.
