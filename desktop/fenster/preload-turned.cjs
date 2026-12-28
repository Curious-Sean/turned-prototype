// Ticket 611: der einzige Zugang des Fensters mit Turned zu Electron, für Schalter und Uhrzeit der Erinnerung. haupt.ts
// prüft Absender und Werte.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("turnedErinnerung", {
  lesen: () => ipcRenderer.invoke("erinnerung-lesen"),
  setzen: (an, uhrzeit) => ipcRenderer.invoke("erinnerung-setzen", an === true, String(uhrzeit)),
});
