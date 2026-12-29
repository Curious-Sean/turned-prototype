// Ticket 660: Was sich die Desktop-App zur Sicherung merkt, wann sie daran erinnert und wie sie den Prozess dafür führt.
// Ohne Electron, Fenster und Dialoge zeigt haupt.ts.
import { fork, type ForkOptions } from "node:child_process";
import { createWriteStream, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SICHERUNG_ERINNERN_TAGE } from "../../src/shared/sicherung";
import type { AnSicherung, Sicherungsergebnis, VonSicherung } from "../dienst/nachrichten";
import { alsZeitstempel } from "../dienst/sicherung";

export const ENDUNG = "turned-sicherung";
/** Bis der Prozess nach "Abbrechen" selbst endet. Er hört zwischen zwei Stücken von 1 MB hin. */
const GEDULD_MS = 30_000;

export interface Sicherungszettel {
  ordner: string | null;
  letzte: string | null;
  erinnern: boolean;
  /** Seit wann Turned hier läuft, für die Erinnerung vor der ersten Sicherung. */
  seit: string;
  /** Wann die Person den Hinweis weggeklickt hat. */
  spaeter: string | null;
}

const datei = (daten: string) => join(daten, "sicherung.json");

/** Beim ersten Mal entsteht der Zettel, damit die 30 Tage zählen. */
export function sicherungszettelLesen(daten: string, jetzt = new Date()): Sicherungszettel {
  let wert: Partial<Record<keyof Sicherungszettel, unknown>> = {};
  try {
    wert = (JSON.parse(readFileSync(datei(daten), "utf8")) as typeof wert | null) ?? {};
  } catch {
    // Fehlt oder ist unlesbar: Startwerte.
  }
  const text = (t: unknown) => (typeof t === "string" ? t : null);
  const zeit = (t: unknown) => (typeof t === "string" && !Number.isNaN(Date.parse(t)) ? t : null);
  const seit = zeit(wert.seit);
  const zettel = { ordner: text(wert.ordner), letzte: zeit(wert.letzte), erinnern: wert.erinnern !== false, seit: seit ?? jetzt.toISOString(), spaeter: zeit(wert.spaeter) };
  if (seit === null) sicherungszettelSchreiben(daten, zettel);
  return zettel;
}

export function sicherungszettelSchreiben(daten: string, zettel: Sicherungszettel): void {
  writeFileSync(`${datei(daten)}.neu`, JSON.stringify(zettel));
  renameSync(`${datei(daten)}.neu`, datei(daten));
}

export function sicherungFaellig({ erinnern, seit, letzte, spaeter }: Sicherungszettel, jetzt = new Date()): boolean {
  const zuletzt = Math.max(...[seit, letzte, spaeter].map((zeit) => (zeit === null ? 0 : Date.parse(zeit))));
  return erinnern && jetzt.getTime() - zuletzt >= SICHERUNG_ERINNERN_TAGE * 24 * 60 * 60 * 1000;
}

/** Ein Name, den es im Ordner noch nicht gibt. */
export function sicherungsziel(ordner: string, jetzt = new Date()): string {
  const name = `Turned-Sicherung-${alsZeitstempel(jetzt)}`;
  for (let n = 1; ; n++) {
    const ziel = join(ordner, `${name}${n === 1 ? "" : `-${n}`}.${ENDUNG}`);
    if (!existsSync(ziel) && !existsSync(`${ziel}.unfertig`)) return ziel;
  }
}

/** Startet den Prozess für einen Auftrag und wartet auf sein Ende. `geprueft` läuft, bevor er die Daten tauscht. */
export function auftragAusfuehren(
  start: { programm: string; protokoll: string; optionen: ForkOptions },
  auftrag: Extract<AnSicherung, { art: "sichern" | "wiederherstellen" }>,
  lauf: { abbruch: AbortSignal; melden: (nachricht: Extract<VonSicherung, { art: "fortschritt" }>) => void; geprueft?: () => Promise<void> },
): Promise<Sicherungsergebnis> {
  if (lauf.abbruch.aborted) return Promise.resolve({ art: "gescheitert", grund: "abgebrochen" });
  return new Promise((fertig) => {
    const protokoll = createWriteStream(start.protokoll);
    const prozess = fork(start.programm, [], { ...start.optionen, stdio: ["ignore", "pipe", "pipe", "ipc"] });
    prozess.stdout?.pipe(protokoll, { end: false });
    prozess.stderr?.pipe(protokoll, { end: false });
    const senden = (nachricht: AnSicherung) => { if (prozess.connected) prozess.send(nachricht); };
    let ergebnis: Sicherungsergebnis = { art: "gescheitert", grund: "fehler" };
    let uhr: NodeJS.Timeout | undefined;
    let tauscht = false;
    const abbrechen = () => {
      senden({ art: "abbrechen" });
      // Das Tauschen dauert kurz und soll nie mittendrin enden.
      if (!tauscht) uhr = setTimeout(() => prozess.kill("SIGKILL"), GEDULD_MS);
    };
    lauf.abbruch.addEventListener("abort", abbrechen, { once: true });
    prozess.on("message", (nachricht: VonSicherung) => {
      if (nachricht.art === "fortschritt") lauf.melden(nachricht);
      else if (nachricht.art === "geprueft") {
        void (lauf.geprueft?.() ?? Promise.resolve()).then(() => {
          if (lauf.abbruch.aborted) return;
          tauscht = true;
          senden({ art: "tauschen" });
        });
      } else ergebnis = nachricht;
    });
    const ende = () => {
      clearTimeout(uhr);
      lauf.abbruch.removeEventListener("abort", abbrechen);
      protokoll.end();
      const verstummt = ergebnis.art === "gescheitert" && ergebnis.grund === "fehler" && lauf.abbruch.aborted;
      fertig(verstummt ? { art: "gescheitert", grund: "abgebrochen" } : ergebnis);
    };
    prozess.once("error", (fehler) => { console.error(fehler); ende(); });
    prozess.once("exit", ende);
    senden(auftrag);
  });
}
