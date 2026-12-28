import { mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Ablage für hochgeladene Dateien, getrennt von der Datenbank (01-architektur.md, "Objektspeicher").
 * Der Schlüssel ist Person und Dokument: Jeder Upload hat seine eigene Datei, auch dieselbe Datei zweimal
 * (02-datenmodell.md, "Dokumente in einer Session", Ticket 75). Bilder in eigenen Notizen liegen ebenso hier, mit der
 * id aus `notiz_bild` statt der des Dokuments (Ticket 112).
 */
export interface Ablage {
  speichern(personId: string, dokumentId: string, daten: Uint8Array): Promise<void>;
  lesen(personId: string, dokumentId: string): Promise<Uint8Array<ArrayBuffer>>;
  /** Löscht die Datei des Dokuments. Fehlt sie schon, etwa nach einem gescheiterten Upload, ist das kein Fehler. */
  loeschen(personId: string, dokumentId: string): Promise<void>;
  /** Löscht alle Dateien der Person, für "Konto löschen" (Ticket 40) und "Turned zurücksetzen" (Ticket 623). Hat sie keine, ist das kein Fehler. */
  allesLoeschen(personId: string): Promise<void>;
}

const PERSON = /^[A-Za-z0-9_-]+$/;
const DOKUMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Ablage in einem Ordner auf dem Server: ein Unterordner pro Person, eine Datei pro Dokument. */
export function ablageImOrdner(ordner: string): Ablage {
  // Nur geprüfte Namen kommen in den Pfad, so zeigt kein Schlüssel aus dem Ordner hinaus.
  const pfad = (personId: string, dokumentId: string) => {
    if (!PERSON.test(personId) || !DOKUMENT.test(dokumentId)) throw new Error("Ungültiger Schlüssel der Ablage");
    return join(ordner, personId, dokumentId);
  };
  return {
    async speichern(personId, dokumentId, daten) {
      await sicherSchreiben(pfad(personId, dokumentId), daten);
    },
    async lesen(personId, dokumentId) {
      return new Uint8Array(await readFile(pfad(personId, dokumentId)));
    },
    async loeschen(personId, dokumentId) {
      try {
        await unlink(pfad(personId, dokumentId));
      } catch (fehler) {
        if ((fehler as NodeJS.ErrnoException).code !== "ENOENT") throw fehler;
      }
    },
    async allesLoeschen(personId) {
      if (!PERSON.test(personId)) throw new Error("Ungültiger Schlüssel der Ablage");
      await rm(join(ordner, personId), { recursive: true, force: true });
    },
  };
}

/** Erst unter anderem Namen schreiben, dann umbenennen: Ein Absturz hinterlässt keine halbe Datei unter dem Schlüssel. */
async function sicherSchreiben(ziel: string, daten: Uint8Array): Promise<void> {
  await mkdir(dirname(ziel), { recursive: true });
  const zwischen = `${ziel}.${String(process.pid)}.${String(Date.now())}.teil`;
  await writeFile(zwischen, daten);
  await rename(zwischen, ziel);
}
