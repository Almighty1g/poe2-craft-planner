// Exposes a tiny price-fetch bridge to the renderer. The fetch runs in the main
// process (no CORS there); see price-source.js for the caching and stop rules.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("poeapi", {
  fetchLeagues: () => ipcRenderer.invoke("fetch-leagues"),
  fetchPrices: (league, force) => ipcRenderer.invoke("fetch-prices", league, force),
  fetchPictures: (names) => ipcRenderer.invoke("fetch-pictures", names),
  appVersion: () => ipcRenderer.invoke("app-version"),
  memory: () => ipcRenderer.invoke("memory"),
  checkUpdate: () => ipcRenderer.invoke("check-update"),
  installUpdate: () => ipcRenderer.invoke("install-update"),
  onUpdate: (tell) => ipcRenderer.on("update-state", (_e, state) => tell(state)),
  openExternal: (url) => ipcRenderer.invoke("open-external", url)
});

// Hardware-locked licensing (used by license.html).
contextBridge.exposeInMainWorld("license", {
  hwid: () => ipcRenderer.invoke("license:hwid"),
  status: () => ipcRenderer.invoke("license:status"),
  activate: (key) => ipcRenderer.invoke("license:activate", key)
});
