// Ticket 660: Sichern und Wiederherstellen in einem eigenen Prozess, damit das Fenster dabei bedienbar bleibt. Das Fenster
// startet ihn wie den Dienst und schickt ihm genau einen Auftrag (AnSicherung in nachrichten.ts).
import { fileURLToPath } from "node:url";
import { juengsteMigration, type Ort } from "./datenbank";
import type { AnSicherung, Sicherungsergebnis, VonSicherung } from "./nachrichten";
import { sichern, Sicherungsfehler, type Lauf } from "./sicherung";
import { bereitlegen, tauschen } from "./wiederherstellen";

const ort: Ort = { daten: process.env.TURNED_DATEN ?? "", programme: process.env.TURNED_PROGRAMME ?? "" };
const MIGRATIONEN = fileURLToPath(new URL("../../drizzle", import.meta.url));

function senden(nachricht: VonSicherung): Promise<void> {
  return new Promise((fertig) => {
    if (process.send && process.connected) process.send(nachricht, undefined, undefined, () => { fertig(); });
    else fertig();
  });
}

const abbruch = new AbortController();
let darfTauschen: () => void = () => undefined;
const freigabe = new Promise<void>((fertig, scheitern) => {
  darfTauschen = fertig;
  abbruch.signal.addEventListener("abort", () => { scheitern(new Sicherungsfehler("abgebrochen")); });
});
freigabe.catch(() => undefined);

let zuletzt = "";
const lauf: Lauf = {
  signal: abbruch.signal,
  // Höchstens eine Meldung je Prozent.
  fortschritt: (schritt, anteil) => {
    const neu = `${schritt} ${Math.floor(anteil * 100)}`;
    if (neu === zuletzt) return;
    zuletzt = neu;
    void senden({ art: "fortschritt", schritt, anteil });
  },
};

async function ausfuehren(auftrag: Extract<AnSicherung, { art: "sichern" | "wiederherstellen" }>): Promise<Sicherungsergebnis> {
  try {
    if (auftrag.art === "sichern") return { art: "gesichert", ...(await sichern(ort, auftrag, lauf)) };
    await bereitlegen(ort, { ...auftrag, migration: await juengsteMigration(MIGRATIONEN) }, lauf);
    await senden({ art: "geprueft" });
    await freigabe;
    return { art: "wiederhergestellt", alt: await tauschen(ort) };
  } catch (fehler) {
    console.error(fehler);
    return { art: "gescheitert", grund: fehler instanceof Sicherungsfehler ? fehler.grund : "fehler" };
  }
}

delete process.env.ELECTRON_RUN_AS_NODE;
// Endet das Fenster, bricht der Prozess ab und räumt auf. Ein begonnenes Tauschen führt er zu Ende.
process.once("disconnect", () => { abbruch.abort(); });
process.on("message", (nachricht: AnSicherung) => {
  if (nachricht.art === "abbrechen") abbruch.abort();
  else if (nachricht.art === "tauschen") darfTauschen();
  else void ausfuehren(nachricht).then(senden).then(() => { process.exit(0); });
});
