# Margin desktop

Build and install commands, run from the repository root. Installers land in
`apps/desktop/release/`.

Build each installer **on its own OS**. The PDF canvas binding
(`@napi-rs/canvas`) ships one prebuilt binary per platform, and `bun install`
fetches only the current one. A macOS or Windows build made on Linux would
start, then fail on the first PDF. The build script refuses to try.

Before the first build on any machine:

```bash
bun install
```

| Platform                   | Build                         | Install                         | Output                         |
| -------------------------- | ----------------------------- | ------------------------------- | ------------------------------ |
| macOS                      | `bun run desktop:build:mac`   | `bun run desktop:install:mac`   | `Margin-<ver>-<arch>.dmg`      |
| Windows                    | `bun run desktop:build:win`   | `bun run desktop:install:win`   | `Margin-<ver>-x64.exe`         |
| Linux (any distro)         | `bun run desktop:build:linux` | `bun run desktop:install:linux` | `Margin-<ver>-x86_64.AppImage` |
| Debian / Ubuntu / Mint     | `bun run desktop:build:deb`   | `bun run desktop:install:deb`   | `Margin-<ver>-amd64.deb`       |
| Arch / Manjaro / Endeavour | `bun run desktop:build:arch`  | `bun run desktop:install:arch`  | `Margin-<ver>-x64.pacman`      |

From `apps/desktop` the same commands are `bun run package:<target>` and
`bun run install-app:<target>`. `bun run package:all-linux` builds the AppImage,
deb and pacman packages together. `bun run install-app` with no target picks
one for the current machine.

## What each install does

- **macOS**: copies `Margin.app` into `/Applications`. The build is unsigned,
  so a copy downloaded from somewhere else needs right-click, then Open, the
  first time.
- **Windows**: runs the installer silently for the current user (no admin).
  The app goes in `%LOCALAPPDATA%\Programs\Margin`, with Start menu and desktop
  shortcuts. Uninstall it from Settings, then Apps.
- **AppImage**: copies it to `~/Applications/Margin.AppImage` and adds a
  launcher entry in `~/.local/share/applications`. Ubuntu 22.04 and later also
  need `sudo apt install libfuse2`. On Ubuntu 23.10 and later, AppArmor blocks
  Chromium's sandbox for AppImages. Use the `.deb` there, which sets the
  sandbox up.
- **Debian**: `sudo apt install` of the `.deb`, so missing dependencies get
  pulled in. Remove it with `sudo apt remove margin`.
- **Arch**: `sudo pacman -U` of the package. Remove it with `sudo pacman -R margin`.

## Build requirements

- All platforms: [Bun](https://bun.sh) 1.4+.
- Arch package: `bsdtar`. Install it with `sudo pacman -S libarchive` on Arch,
  or `sudo apt install libarchive-tools` to build it on Debian/Ubuntu.
- macOS: Xcode command line tools (`xcode-select --install`).
