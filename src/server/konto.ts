import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type pg from "pg";
import type { TurnedZuruecksetzen } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import type { Ablage } from "./dokumente/ablage";
import { dateienLoeschen } from "./dokumente/dateisperre";
import type { Warteschlange } from "./dokumente/warteschlange";

// Ticket 696, ADR 0016: Turned hat ein unsichtbares Konto, ohne Login. Die Trennung der Daten nach Person bleibt, darum
// gibt es weiter eine Zeile in `person`. `pool` meldet sich als turned_auth an, nur diese Rolle legt Personen an und löscht sie.

/** Legt eine Person an. Den Namen vergeben nur Tests und Skripte. Gibt es ihn schon, geschieht nichts. */
export async function kontoAnlegen(pool: pg.Pool, benutzername = ""): Promise<{ personId: string }> {
  const personId = randomUUID();
  await pool.query("INSERT INTO person (id, username) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING", [personId, benutzername]);
  return { personId };
}

/** Welches Konto zuerst kommt, wenn es mehrere gibt. Auch der Umzug (umzug.ts) richtet sich danach. */
export const KONTO_ZUERST = "ORDER BY administrator DESC, created_at, id LIMIT 1";

/**
 * Das Konto, das Turned öffnet: das des Administrators, sonst das älteste. Gibt es keines, legt Turned eines an. Weitere
 * Konten bleiben unverändert in der Datenbank.
 */
export async function kontoOeffnen(pool: pg.Pool): Promise<string> {
  const suchen = async () => (await pool.query<{ id: string }>(`SELECT id FROM person ${KONTO_ZUERST}`)).rows[0]?.id;
  const da = await suchen();
  if (da !== undefined) return da;
  // Zwei Anfragen zugleich legen nur eines an: Der leere Name ist eindeutig.
  await kontoAnlegen(pool);
  const neu = await suchen();
  if (neu === undefined) throw new Error("Konto nicht angelegt");
  return neu;
}

/** Was "Konto löschen" und "Turned zurücksetzen" ausser der Datenbank brauchen. */
interface Loeschdienste {
  ablage: Ablage;
  warteschlange: Warteschlange;
}

/**
 * Der gemeinsame Ablauf von "Konto löschen" (Ticket 40) und "Turned zurücksetzen" (Ticket 623): sofort und endgültig, ohne
 * Papierkorb (02-datenmodell.md, "Papierkorb"). Die Warnung zeigt die Oberfläche vorher. `zeilenLoeschen` leert die Datenbank. Erst danach fallen die Dateien: Bricht das ab, bleiben Dateien ohne Zeile zurück, aber keine Zeile ohne ihre
 * Datei.
 */
async function allesLoeschen({ ablage, warteschlange }: Loeschdienste, personId: string, zeilenLoeschen: () => Promise<unknown>): Promise<void> {
  // Erst die Aufträge der Warteschlange (Ticket 166): Ein wartender startet so nicht mehr. Ein laufender rechnet zu Ende,
  // aber jede Zeile, die er danach schreibt, scheitert am Fremdschlüssel auf Person oder Dokument. Ein Upload in einem
  // zweiten Tab ist entweder vorher samt Datei und Auftrag fertig oder beginnt erst danach (Ticket 636, dateisperre.ts).
  // Nach dem Löschen nochmals, für einen Auftrag, den eine Stelle ohne diese Sperre inzwischen eingereiht hat.
  await dateienLoeschen(personId, async () => {
    await warteschlange.personEntfernen(personId);
    await zeilenLoeschen();
    await warteschlange.personEntfernen(personId);
    await ablage.allesLoeschen(personId);
  });
}

/**
 * "Alles löschen" (Ticket 40, 05-transparenz-datenschutz.md, "Löschung"). Jede Tabelle mit Daten der Person hängt mit
 * "on delete cascade" an der Zeile in `person`. Die nächste Anfrage öffnet ein neues, leeres Konto.
 */
export async function kontoLoeschen(pool: pg.Pool, dienste: Loeschdienste, personId: string): Promise<void> {
  await allesLoeschen(dienste, personId, () => pool.query("DELETE FROM person WHERE id = $1", [personId]));
}

/**
 * "Turned zurücksetzen" (Ticket 623, entschieden am 28.12.2026 vom Gründer): Die Inhalte gehen immer, die Einstellungen samt
 * eigenen Schlüsseln und Verbindungen nur mit `einstellungen`. Was bleibt, legt die Funktion `person_zuruecksetzen` in den
 * Migrationen fest.
 */
export async function turnedZuruecksetzen(dienste: Loeschdienste & { db: Datenbank }, personId: string, { einstellungen }: TurnedZuruecksetzen): Promise<void> {
  await allesLoeschen(dienste, personId, () => alsPerson(dienste.db, personId, (tx) => tx.execute(sql`SELECT person_zuruecksetzen(${einstellungen})`)));
}
