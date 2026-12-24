import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, Menu, shell, type Rectangle } from "electron";
import { createLocalApi, pdfPathFor } from "../core/api.ts";
import { openDatabase } from "../core/db.ts";
import { pendingUploads } from "../core/process-upload.ts";
import { createShareServer, type ShareController } from "../core/share.ts";
import { createParserHost } from "./parser-host.ts";
import { APP_ORIGIN, handleScheme, registerScheme } from "./protocol.ts";

const here = dirname(fileURLToPath(import.meta.url));
/** Dev: the client's Vite dev server in desktop mode (see scripts/dev.ts). */
const devUrl = process.env.MARGIN_DEV_URL;

app.setName("Margin");
// A separate library (tests, trying things out) without touching the real one.
if (process.env.MARGIN_USER_DATA) app.setPath("userData", process.env.MARGIN_USER_DATA);
registerScheme();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  void app.whenReady().then(start);
}

let stopParser: (() => void) | undefined;
let share: ShareController | undefined;

function start() {
  const dataDir = app.getPath("userData");
  mkdirSync(dataDir, { recursive: true });
  const dbPath = join(dataDir, "margin.db");
  const pdfDir = join(dataDir, "pdfs");
  const db = openDatabase(dbPath);

  const parser = createParserHost({ db, dbPath, script: join(here, "parser.mjs") });
  stopParser = parser.stop;
  share = createShareServer({
    db,
    pdfDir,
    deviceName: hostname(),
    // PDFs a phone sends are parsed like any other.
    enqueue: (id) => parser.enqueue(id, pdfPathFor(pdfDir, id)),
  });
  const api = createLocalApi({
    share,
    db,
    pdfDir,
    enqueue: parser.enqueue,
    devOrigin: devUrl ? new URL(devUrl).origin : undefined,
  });
  handleScheme({
    api,
    rendererDir: devUrl
      ? null
      : app.isPackaged
        ? join(process.resourcesPath, "renderer")
        : resolve(here, "../../client/dist-desktop/client"),
  });

  // Anything left half-parsed when the app last quit.
  for (const id of pendingUploads(db)) parser.enqueue(id, pdfPathFor(pdfDir, id));

  // No File/Edit/View bar: the app has its own header. macOS keeps its menu
  // (it lives in the system top bar and carries Cmd+Q / Cmd+C / Cmd+V).
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);

  createWindow(dataDir);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(dataDir);
  });
}

function createWindow(dataDir: string) {
  const stateFile = join(dataDir, "window-state.json");
  const saved = readWindowState(stateFile);
  const win = new BrowserWindow({
    width: saved?.bounds.width ?? 1280,
    height: saved?.bounds.height ?? 860,
    x: saved?.bounds.x,
    y: saved?.bounds.y,
    minWidth: 380,
    minHeight: 520,
    title: "Margin",
    backgroundColor: "#F2EBDD",
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (saved?.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());

  const appOrigin = devUrl ? new URL(devUrl).origin : APP_ORIGIN;
  // Links out of the app open in the browser; the window stays on the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    // (Node's URL gives custom schemes the origin "null", so compare prefixes.)
    if (url === appOrigin || url.startsWith(`${appOrigin}/`)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });

  // A reload or a closed window can't close its share dialog; stop sharing for it.
  win.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) void share?.stop();
  });
  win.on("closed", () => void share?.stop());

  win.on("close", () => {
    writeWindowState(stateFile, { bounds: win.getNormalBounds(), maximized: win.isMaximized() });
  });

  void win.loadURL(devUrl ?? `${APP_ORIGIN}/`);
  if (devUrl) win.webContents.openDevTools({ mode: "detach" });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  stopParser?.();
  void share?.stop();
});

type WindowState = { bounds: Rectangle; maximized: boolean };

function readWindowState(file: string): WindowState | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as WindowState;
  } catch {
    return null;
  }
}

function writeWindowState(file: string, state: WindowState) {
  try {
    writeFileSync(file, JSON.stringify(state));
  } catch {
    // Not worth failing a quit over.
  }
}
