// Updates from this repository's GitHub releases (electron-updater). The new installer is downloaded in the background and only
// run when the user clicks "Restart". Before that its signature is checked: the key that signs is kept off GitHub, so an installer
// that somebody else put into a release is never run. Without Electron, so that tests can drive it: everything comes in as an argument.
const crypto = require("crypto"), fs = require("fs");

const UPDATE_PUBKEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAJswUQ2gAtKqe/bVAbnzp+79sUYFSbuSxLdGE02rlldw=\n-----END PUBLIC KEY-----\n";
const RELEASES = "https://github.com/Almighty1g/poe2-craft-planner/releases";
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const installerName = version => "PoE2-Craft-Planner-Setup-" + version + ".exe";
const signatureUrl = version => RELEASES + "/download/v" + version + "/" + installerName(version) + ".sig";
// What is signed: the product, the version and the installer's digest. With the version in it an older signed installer cannot pass for a new one.
const signedText = (version, sha512) => Buffer.from(["poe2-craft-planner update", version, sha512].join("\n"));

function digest(file) {
  return new Promise((give, fail) => {
    const hash = crypto.createHash("sha512");
    fs.createReadStream(file).on("error", fail).on("data", d => hash.update(d)).on("end", () => give(hash.digest("hex")));
  });
}
function genuine(version, sha512, signature, key = UPDATE_PUBKEY) {
  try { return VERSION.test(version) && crypto.verify(null, signedText(version, sha512), key, Buffer.from(String(signature).trim(), "base64")); }
  catch (e) { return false; }
}

// tell(state): {state: "none" | "downloading" | "ready" | "failed", version, page}. check() never throws; install() is false unless ready.
function createUpdater({autoUpdater, current, fetch, tell = () => {}, key = UPDATE_PUBKEY, timeoutMs = 20000}) {
  let now = {state: "none"}, checking = null;
  const set = next => { now = Object.assign({page: RELEASES}, next); tell(now); return now; };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;      // nothing is installed before its signature is checked and the user says so
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = /-/.test(current);   // a beta gets betas and releases, a release only gets releases
  autoUpdater.on("error", () => { if (now.state !== "ready") set({state: "failed", version: now.version}); });
  autoUpdater.on("update-available", info => { if (now.state !== "ready") set({state: "downloading", version: info.version}); });
  autoUpdater.on("update-downloaded", async info => {
    try {
      const reply = await fetch(signatureUrl(info.version), {signal: AbortSignal.timeout(timeoutMs)});
      if (!reply.ok) throw Error("no signature");
      if (!genuine(info.version, await digest(info.downloadedFile), await reply.text(), key)) throw Error("wrong signature");
      set({state: "ready", version: info.version, file: info.downloadedFile});
    } catch (e) { set({state: "failed", version: info.version}); }
  });
  return {
    status: () => now,
    check() {
      if (!checking) checking = Promise.resolve().then(() => autoUpdater.checkForUpdates()).catch(() => { if (now.state !== "ready") set({state: "failed", version: now.version}); })
        .then(() => { checking = null; return now; });
      return checking;
    },
    install() {
      if (now.state !== "ready") return false;
      autoUpdater.quitAndInstall(false, true);
      return true;
    }
  };
}
module.exports = {createUpdater, genuine, digest, signedText, signatureUrl, installerName, RELEASES, UPDATE_PUBKEY};
