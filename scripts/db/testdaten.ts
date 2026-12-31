// Leert die Datenbank für die Entwicklung: alles, was beim Testen von Hand entsteht. Konten und Einstellungen bleiben.
import pg from "pg";
import type { Ablage } from "../../src/server/dokumente/ablage";
import { devOrt, meintDevDatenbank, type DevOrt } from "./dev-datenbank";

/**
 * Diese Tabellen bleiben. Jede andere gilt als Testdaten, auch eine künftige. `tokenverbrauch` bleibt, weil das Geld
 * ausgegeben ist: Ohne ihn zählte das Wochenlimit wieder ab null.
 */
const BLEIBT = [
  "person",
  "einwilligung",
  "anweisung",
  "uebersicht_vorlage",
  "eigener_schluessel",
  "claude_code_zugang",
  "chatgpt_zugang",
  "lokaler_zugang",
  "dienstschluessel",
  "modellwahl",
  "anbieterschluessel",
  "modellkatalog",
  "tokenverbrauch",
];

export interface Testdaten {
  /** Tabellen mit mindestens einem Eintrag, nach Namen geordnet. */
  tabellen: { name: string; anzahl: number }[];
  /** Die Konten, deren Daten es sind. Sie selbst bleiben. */
  konten: string[];
}

/**
 * Zählt die Testdaten und löscht sie mit `loeschen`, samt den hochgeladenen Dateien. Wirft, wenn `url` nicht auf die
 * Datenbank für die Entwicklung zeigt, damit das Skript nie echte Daten trifft.
 */
export async function testdaten(
  { url, ablage, loeschen }: { url: string; ablage: Ablage; loeschen: boolean },
  ort: DevOrt = devOrt(),
): Promise<Testdaten> {
  if (!meintDevDatenbank(url, ort.port)) {
    throw new Error("DATABASE_URL zeigt nicht auf die Entwicklungs-Datenbank auf diesem Rechner. Nichts gelöscht.");
  }
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const { rows } = await db.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> ALL($1) ORDER BY tablename",
      [BLEIBT],
    );
    // Eine umbenannte Tabelle stünde sonst nicht mehr unter Schutz und würde geleert, etwa die Schlüssel in `eigener_schluessel`.
    const da = await db.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1)",
      [BLEIBT],
    );
    const fehlt = BLEIBT.filter((name) => !da.rows.some((r) => r.name === name));
    if (fehlt.length > 0) {
      throw new Error(
        `Geschützte Tabelle fehlt: ${fehlt.join(", ")}. Wurde sie umbenannt? Pass die Liste BLEIBT in scripts/db/testdaten.ts an. Nichts gelöscht.`,
      );
    }
    const namen = rows.map((r) => db.escapeIdentifier(r.name));
    const tabellen: Testdaten["tabellen"] = [];
    for (const [i, { name }] of rows.entries()) {
      const ergebnis = await db.query<{ anzahl: number }>(`SELECT count(*)::int AS anzahl FROM ${namen[i] ?? ""}`);
      const anzahl = ergebnis.rows[0]?.anzahl ?? 0;
      if (anzahl > 0) tabellen.push({ name, anzahl });
    }
    const personen = await db.query<{ id: string; username: string }>("SELECT id, username FROM person ORDER BY username");
    if (loeschen) {
      // Ohne CASCADE: Verweist je eine bleibende Tabelle auf eine gelöschte, bricht Postgres ab, statt sie mit zu leeren.
      await db.query(`TRUNCATE ${namen.join(", ")}`);
      for (const { id } of personen.rows) await ablage.allesLoeschen(id);
    }
    return { tabellen, konten: personen.rows.map((p) => p.username) };
  } finally {
    await db.end();
  }
}
