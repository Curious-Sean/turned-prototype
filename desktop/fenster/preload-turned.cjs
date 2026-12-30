// Der einzige Zugang des Fensters mit Turned zu Electron: die Erinnerung (Ticket 611), das Aktualisieren (Ticket 633)
// und die Sicherung (Ticket 660).
// haupt.ts prüft Absender und Werte.
const { contextBridge, ipcRenderer } = require("electron");

// Unter Linux gibt es die Erinnerung nicht, ohne diesen Zugang zeigen die Einstellungen sie nicht.
if (process.platform !== "linux") {
  contextBridge.exposeInMainWorld("turnedErinnerung", {
    lesen: () => ipcRenderer.invoke("erinnerung-lesen"),
    setzen: (an, uhrzeit) => ipcRenderer.invoke("erinnerung-setzen", an === true, String(uhrzeit)),
  });
}

contextBridge.exposeInMainWorld("turnedAktualisierung", {
  lesen: () => ipcRenderer.invoke("aktualisierung-lesen"),
  setzen: (an) => ipcRenderer.invoke("aktualisierung-setzen", an === true),
  suchen: () => ipcRenderer.invoke("aktualisierung-suchen"),
  ausfuehren: () => ipcRenderer.invoke("aktualisierung-ausfuehren"),
  beobachten: (melden) => {
    const hoerer = (_ereignis, neu) => { melden(neu); };
    ipcRenderer.on("aktualisierung", hoerer);
    return () => { ipcRenderer.off("aktualisierung", hoerer); };
  },
});

contextBridge.exposeInMainWorld("turnedSicherung", {
  lesen: () => ipcRenderer.invoke("sicherung-lesen"),
  ordnerWaehlen: () => ipcRenderer.invoke("sicherung-ordner"),
  erinnern: (an) => ipcRenderer.invoke("sicherung-erinnern", an === true),
  spaeter: () => ipcRenderer.invoke("sicherung-spaeter"),
  sichern: (passwort) => ipcRenderer.invoke("sicherung-sichern", String(passwort)),
});
