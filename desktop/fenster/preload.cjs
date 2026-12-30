// Ticket 585: Nur das Startfenster lädt diese Datei. Das Fenster mit Turned selbst bekommt keine Verbindung zu Electron.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("turned", {
  beiStand: (tun) => ipcRenderer.on("stand", (_e, stand) => tun(stand)),
  beiWiederherstellung: (tun) => ipcRenderer.on("wiederherstellung", (_e, texte) => tun(texte)),
  beiVorgang: (tun) => ipcRenderer.on("vorgang", (_e, vorgang) => tun(vorgang)),
  abbrechen: () => ipcRenderer.invoke("vorgang-abbrechen"),
  sicherungWaehlen: () => ipcRenderer.invoke("wiederherstellung-waehlen"),
  wiederherstellen: (passwort) => ipcRenderer.invoke("wiederherstellen", String(passwort)),
});
