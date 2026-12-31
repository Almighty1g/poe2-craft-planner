// Electron main process — creates the window and loads the planner UI.
const { app, BrowserWindow, Menu, shell, ipcMain } = require("electron");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");

// The search for a plan runs in a worker of the page. Without this its heap can be as small as a quarter of the computer's memory; 4 GB is the most
// that a page can have. (The large tables of the search are not in that heap. How much they may take the page works out from "memory".)
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=4096");
ipcMain.handle("memory", () => {
  // (What a Mac calls free leaves out what only holds copies of files. The kilobytes of Electron's own numbers.)
  const { fileBacked = 0, purgeable = 0 } = process.platform === "darwin" ? process.getSystemMemoryInfo() : {};
  return { total: os.totalmem(), free: os.freemem() + 1024 * (fileBacked + purgeable) };
});

/* ===================== HARDWARE-LOCKED LICENSING ===================== */
// The app unlocks only with a key signed (by the private keygen) for THIS machine's HWID.
// Only the PUBLIC key ships here, so keys can't be forged. Verification happens in main.
const LICENSE_PUBKEY =
  "-----BEGIN PUBLIC KEY-----\n" +
  "MCowBQYDK2VwAyEAQvqGkKUfRhGYERpDUyvC8QOY5jbaSN9p2On1xxRLocI=\n" +
  "-----END PUBLIC KEY-----\n";

let HWID = "UNKNOWN";
try {
  const { machineIdSync } = require("node-machine-id");
  HWID = machineIdSync().replace(/[^a-f0-9]/gi, "").slice(0, 32).toUpperCase();
} catch (e) { /* fall back below */ }
if (HWID === "UNKNOWN" || HWID.length < 16) {
  // fallback fingerprint if node-machine-id is unavailable
  const macs = Object.values(os.networkInterfaces()).flat()
    .filter(n => n && !n.internal && n.mac && n.mac !== "00:00:00:00:00:00").map(n => n.mac).sort();
  HWID = crypto.createHash("sha256")
    .update([os.hostname(), os.platform(), os.arch(), os.cpus()[0] && os.cpus()[0].model, macs[0] || ""].join("|"))
    .digest("hex").slice(0, 32).toUpperCase();
}

const licenseFile = () => path.join(app.getPath("userData"), "license.key");
function verifyKey(key) {
  try {
    return crypto.verify(null, Buffer.from(HWID), LICENSE_PUBKEY, Buffer.from(String(key).trim(), "base64"));
  } catch (e) { return false; }
}
function isLicensed() {
  try { return verifyKey(fs.readFileSync(licenseFile(), "utf8")); } catch (e) { return false; }
}
ipcMain.handle("license:hwid", () => HWID);
ipcMain.handle("license:status", () => isLicensed());
ipcMain.handle("license:activate", (e, key) => {
  if (verifyKey(key)) {
    try { fs.writeFileSync(licenseFile(), String(key).trim()); } catch (err) {}
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.loadFile(path.join(__dirname, "renderer", "index.html"));   // unlock → load planner
    return true;
  }
  return false;
});

/* ===================== UPDATES ===================== */
// updater.js downloads a newer release in the background and checks its signature; the user decides when to restart.
const APP_VERSION = require("./package.json").version;
let updater = null;
function updates() {
  if (!updater && app.isPackaged && process.platform === "win32") {
    updater = require("./updater.js").createUpdater({ autoUpdater: require("electron-updater").autoUpdater, current: APP_VERSION, fetch,
      tell: state => BrowserWindow.getAllWindows().forEach(w => w.webContents.send("update-state", { state: state.state, version: state.version, page: state.page })) });
  }
  return updater;
}
ipcMain.handle("app-version", () => APP_VERSION);
ipcMain.handle("check-update", async () => { const u = updates(); if (!u) return { state: "none" }; const s = await u.check(); return { state: s.state, version: s.version, page: s.page }; });
ipcMain.handle("install-update", () => { const u = updates(); return !!u && u.install(); });
ipcMain.handle("open-external", (_e, url) => { try { shell.openExternal(String(url)); } catch (e) {} });

// Live prices and the league list come from poe.ninja (price-source.js), cached in the user's app data.
let priceSource = null;
function prices() {
  if (!priceSource) priceSource = require("./price-source.js").createPriceSource({
    fetch, cacheFile: path.join(app.getPath("userData"), "price-cache.json"), pictureFile: path.join(app.getPath("userData"), "picture-cache.json"),
    userAgent: `PoE2CraftPlanner/${APP_VERSION} (desktop app)` });
  return priceSource;
}
ipcMain.handle("fetch-leagues", () => prices().leagues());
ipcMain.handle("fetch-prices", (_e, league, force) => prices().prices(league, { force: force === true }));
ipcMain.handle("fetch-pictures", (_e, names) => prices().pictures(names));

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 880,
    minWidth: 720,
    minHeight: 600,
    backgroundColor: "#0b0908",
    title: "PoE2 Craft Planner " + APP_VERSION,
    autoHideMenuBar: true,            // hide the menu bar (toggle with Alt)
    webPreferences: { contextIsolation: true, preload: path.join(__dirname, "preload.js") }
  });

  // Gate: show the license screen until a valid key for this machine is present.
  win.loadFile(path.join(__dirname, "renderer", isLicensed() ? "index.html" : "license.html"));

  // open external links (poe2db, Craft of Exile) in the user's real browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
