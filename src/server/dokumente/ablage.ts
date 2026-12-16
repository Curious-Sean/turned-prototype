import { access, mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import pg from "pg";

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
  /** Löscht alle Dateien der Person, für "Konto löschen" (Ticket 40). Hat sie keine, ist das kein Fehler. */
  allesLoeschen(personId: string): Promise<void>;
}

const PERSON = /^[A-Za-z0-9_-]+$/;
const FINGERABDRUCK = /^[a-f0-9]{64}$/;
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

/**
 * Beim Start von turned, vor den Migrationen: Zieht die Dateien aus der Zeit vor Ticket 75, als sie unter Person und
 * Fingerabdruck lagen, zu ihren Dokumenten um. Teilten sich mehrere Dokumente eine Datei, bekommt jedes eine Kopie.
 * Die alte Datei löscht sie erst, wenn jedes ihrer Dokumente seine hat. So geht bei einem Absturz keine Datei verloren,
 * und der nächste Start macht dort weiter. Ohne die Spalte `fingerabdruck`, also nach Migration 0035, tut sie nichts.
 * Liest die Dokumente aller Personen als Superuser über `verwaltungUrl`. Gibt die Zahl der umgezogenen alten Dateien zurück.
 */
export async function ablageUmziehen({ ordner, verwaltungUrl }: { ordner: string; verwaltungUrl: string }): Promise<number> {
  const verwaltung = new pg.Client({ connectionString: verwaltungUrl });
  await verwaltung.connect();
  let zeilen: { id: string; personId: string; fingerabdruck: string }[];
  try {
    const spalte = await verwaltung.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'dokument' AND column_name = 'fingerabdruck'`,
    );
    if (spalte.rowCount === 0) return 0;
    const ergebnis = await verwaltung.query<{ id: string; personId: string; fingerabdruck: string }>(
      `SELECT id, person_id AS "personId", fingerabdruck FROM dokument ORDER BY person_id, fingerabdruck`,
    );
    zeilen = ergebnis.rows;
  } finally {
    await verwaltung.end();
  }

  const gruppen = new Map<string, { personId: string; fingerabdruck: string; dokumentIds: string[] }>();
  for (const z of zeilen) {
    if (!PERSON.test(z.personId) || !FINGERABDRUCK.test(z.fingerabdruck) || !DOKUMENT.test(z.id)) {
      throw new Error(`Ungültiger Schlüssel der Ablage bei Dokument ${z.id}`);
    }
    const schluessel = `${z.personId}/${z.fingerabdruck}`;
    const gruppe = gruppen.get(schluessel) ?? { personId: z.personId, fingerabdruck: z.fingerabdruck, dokumentIds: [] };
    gruppe.dokumentIds.push(z.id);
    gruppen.set(schluessel, gruppe);
  }

  let umgezogen = 0;
  for (const { personId, fingerabdruck, dokumentIds } of gruppen.values()) {
    const alt = join(ordner, personId, fingerabdruck);
    // Fehlt die alte Datei, ist sie schon umgezogen oder wurde nie gespeichert, etwa bei einem gescheiterten Upload.
    if (!(await vorhanden(alt))) continue;
    const daten = await readFile(alt);
    for (const id of dokumentIds) {
      const neu = join(ordner, personId, id);
      if (!(await vorhanden(neu))) await sicherSchreiben(neu, daten);
    }
    await unlink(alt);
    umgezogen++;
  }
  return umgezogen;
}

async function vorhanden(pfad: string): Promise<boolean> {
  try {
    await access(pfad);
    return true;
  } catch (fehler) {
    if ((fehler as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw fehler;
  }
}
