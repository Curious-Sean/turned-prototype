// Erneuert den Seitentext aller eingelesenen PDFs aus den Dateien in der Ablage (Ticket 49). Nur für den Gründer,
// einmal nach dem Update auf den Seitentext mit Zeilenumbrüchen. Ruft kein Modell auf, Bildbeschreibungen bleiben.
// Aufruf: npm run seitentexte:erneuern
// Ein zweiter Lauf ändert nichts mehr. Neu hochladen hilft dagegen nicht: Dieselbe Datei übernimmt die alten Seiten.
import pg from "pg";
import { mitDatenbank } from "./db/dev-datenbank";
import { datenbankVerbinden } from "../src/server/db/client";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { ablageImOrdner } from "../src/server/dokumente/ablage";
import { seitentexteErneuern } from "../src/server/dokumente/einleser";
import { konfigurationLesen } from "../src/server/konfiguration";

const k = konfigurationLesen();
await mitDatenbank(k.DATABASE_URL, async () => {
  await migrieren(k.DATABASE_URL);
  const verbindungen = await rollenFreischalten(k.DATABASE_URL, k.BETTER_AUTH_SECRET);

  // Die Liste aller PDFs über alle Personen hinweg sieht nur die Verwaltung. Gelesen und geschrieben wird danach unter
  // Row-Level Security als die Person des Dokuments.
  const verwaltung = new pg.Client({ connectionString: k.DATABASE_URL });
  await verwaltung.connect();
  let dokumente: { dokumentId: string; personId: string }[];
  try {
    const { rows } = await verwaltung.query<{ dokumentId: string; personId: string }>(
      `SELECT id AS "dokumentId", person_id AS "personId" FROM dokument WHERE art = 'pdf' AND status = 'bereit'`,
    );
    dokumente = rows;
  } finally {
    await verwaltung.end();
  }

  const db = datenbankVerbinden(verbindungen.app);
  const ablage = ablageImOrdner(k.ABLAGE_ORDNER);
  let seiten = 0;
  let mitAenderung = 0;
  try {
    for (const d of dokumente) {
      const geaendert = await seitentexteErneuern({ db, ablage }, d);
      seiten += geaendert;
      if (geaendert > 0) mitAenderung++;
    }
    console.log(
      `${String(dokumente.length)} PDFs geprüft, ${String(mitAenderung)} davon erneuert, ${String(seiten)} Seiten geändert.`,
    );
  } catch (fehler) {
    console.error("Seitentexte nicht erneuert:", fehler instanceof Error ? fehler.message : fehler);
    process.exitCode = 1;
  } finally {
    await db.schliessen();
  }
});
