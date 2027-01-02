import { and, eq } from "drizzle-orm";
import pg from "pg";
import { alsPerson, type Datenbank } from "../db/client";
import { abschnitt, bildbeschreibung, dokument, seite } from "../db/schema";
import type { Gateway } from "../gateway";
import type { Ablage } from "./ablage";
import { bilderBeschreiben } from "./bildbeschreibung";
import { dokumentEinbetten, type Bedeutung } from "../bedeutung";
import { BILDREGELN, DateiUnlesbar, einlesen, PDF } from "./material";
import { SEITENREGELN } from "../../shared/seitenumbruch";
import type { MistralLeser } from "./mistral-ocr";
import type { EinleseAuftrag, Einleser } from "./warteschlange";

/**
 * Die Arbeit des Workers für einen Auftrag. `text`: Datei aus der Ablage lesen, einlesen, Seiten und Inhaltsverzeichnis
 * speichern. Läuft unter Row-Level Security als die Person des Dokuments.
 * Eine unlesbare Datei setzt den Status "fehlgeschlagen". Andere Fehler wirft sie, dann versucht die Warteschlange
 * es nochmals. Wiederholt schreibt sie dieselben Seiten, nicht doppelte.
 *
 * `bilder`, als eigener Auftrag danach (Ticket 796): Ist der Text gespeichert, liest `guenstig`, das Gateway des günstigen Modells, jede gemeldete Seite (Tickets 08 und
 * 69), oder `mistral`, wenn die Person es eingeschaltet hat (Ticket 693). Das Dokument ist dann schon "bereit": Die
 * Session kann starten, auch wenn eine Beschreibung scheitert. Bei einem PDF ohne Textschicht beschreibt sie nichts, sonst ginge das ganze Dokument ans Modell.
 *
 * Danach bettet sie jede Seite mit Text und Bildbeschreibung über `bedeutung` ein, für die Suche nach Bedeutung
 * (Ticket 30). Fällt Cohere aus, bleibt das Dokument ohne Embeddings und die Warteschlange wiederholt nichts: Sonst
 * liefen Einlesen und Bildbeschreibungen nochmals. `npm run embeddings:nachholen` holt es nach. Ohne `bedeutung`,
 * also ohne Schlüssel für Cohere, bettet sie nichts ein.
 */
export function einleserErstellen({
  db,
  ablage,
  guenstig,
  bedeutung = null,
  mistral = null,
}: {
  db: Datenbank;
  ablage: Ablage;
  guenstig: Gateway;
  bedeutung?: Bedeutung | null;
  mistral?: MistralLeser | null;
}): Einleser {
  const text: Einleser["text"] = async ({ dokumentId, personId }) => {
    const [d] = await alsPerson(db, personId, (tx) =>
      tx
        .select({
          dateiname: dokument.dateiname,
          art: dokument.art,
          zeitstempelformat: dokument.zeitstempelformat,
          zeitstempelBeispiel: dokument.zeitstempelBeispiel,
          zeitstempelPosition: dokument.zeitstempelPosition,
          ersteSeite: dokument.ersteSeite,
          originalseiten: dokument.originalseiten,
          bildseiten: dokument.bildseiten,
        })
        .from(dokument)
        .where(eq(dokument.id, dokumentId)),
    );
    // Inzwischen gelöscht: nichts zu tun.
    if (!d) return false;

    const daten = await ablage.lesen(personId, dokumentId);
    let ergebnis;
    try {
      // Bei einem Seitenbereich zählen Seiten und Inhaltsverzeichnis wie das Original (Ticket 66).
      ergebnis = await einlesen(d.dateiname, daten, d, BILDREGELN, d);
    } catch (fehler) {
      if (!(fehler instanceof DateiUnlesbar)) throw fehler;
      console.error(`Dokument ${dokumentId} nicht lesbar:`, fehler.message);
      await alsPerson(db, personId, (tx) =>
        tx.update(dokument).set({ status: "fehlgeschlagen" }).where(eq(dokument.id, dokumentId)),
      );
      return false;
    }

    const { status, seiten, inhaltsverzeichnis } = ergebnis;
    await alsPerson(db, personId, async (tx) => {
      await tx.delete(seite).where(eq(seite.dokumentId, dokumentId));
      // In Stücken, damit auch 200 Seiten unter der Grenze von Postgres für Parameter pro Abfrage bleiben.
      for (let i = 0; i < seiten.length; i += 500) {
        await tx.insert(seite).values(seiten.slice(i, i + 500).map((s) => ({ ...s, personId, dokumentId })));
      }
      // Text und Transkripte tragen die Fassung der Regeln, nach denen ihre Seiten geteilt sind (Ticket 62).
      const seitenregeln = d.art === "pdf" ? {} : { seitenregeln: SEITENREGELN };
      await tx.update(dokument).set({ status, inhaltsverzeichnis, ...seitenregeln }).where(eq(dokument.id, dokumentId));
    });

    return status === "bereit";
  };

  const bilder: Einleser["bilder"] = async ({ dokumentId, personId }) => {
    const { d, seiten } = await alsPerson(db, personId, async (tx) => {
      const [d] = await tx
        .select({ ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten })
        .from(dokument)
        .where(eq(dokument.id, dokumentId));
      const seiten = await tx
        .select({ nr: seite.nr, text: seite.text, meldegruende: seite.meldegruende })
        .from(seite)
        .where(eq(seite.dokumentId, dokumentId))
        .orderBy(seite.nr);
      return { d, seiten };
    });
    // Inzwischen gelöscht: nichts zu tun.
    if (!d) return;
    try {
      const daten = await ablage.lesen(personId, dokumentId);
      await bilderBeschreiben({ db, gateway: guenstig, mistral }, { personId, dokumentId, daten, seiten, lage: d });
    } finally {
      // Auch wenn die Datei fehlt: Sonst stünde für immer da, dass Turned die Bilder liest (Ticket 800).
      await alsPerson(db, personId, (tx) => tx.update(dokument).set({ bilderFertigAm: new Date() }).where(eq(dokument.id, dokumentId)));
    }
    if (bedeutung === null || !(await bedeutung.eingerichtet(personId))) return;
    try {
      await dokumentEinbetten(db, bedeutung, { dokumentId, personId });
    } catch (fehler) {
      console.error(`Dokument ${dokumentId} nicht eingebettet:`, fehler instanceof Error ? fehler.message : fehler);
    }
  };
  return { text, bilder };
}

/**
 * Liest den Text eines schon eingelesenen PDFs neu aus der Ablage und ersetzt `seite.text`, wo er abweicht. Für
 * Dokumente, die vor Ticket 49 ohne Zeilenumbrüche an den Zeilenenden gespeichert wurden. Anders als der Worker
 * beschreibt sie keine Bilder neu, Bildbeschreibungen bleiben, kein Modell wird aufgerufen. Zeichenzahl und Inhaltsverzeichnis
 * bleiben, denn Zeilenumbrüche zählen nicht als Zeichen. Gibt die Zahl der geänderten Seiten zurück.
 * Transkripte, gelöschte und unlesbare Dokumente überspringt sie. Mehrfaches Erneuern ändert nichts mehr.
 */
export async function seitentexteErneuern(
  { db, ablage }: { db: Datenbank; ablage: Ablage },
  { dokumentId, personId }: EinleseAuftrag,
): Promise<number> {
  const [d] = await alsPerson(db, personId, (tx) =>
    tx
      .select({ dateiname: dokument.dateiname, art: dokument.art, ersteSeite: dokument.ersteSeite, originalseiten: dokument.originalseiten })
      .from(dokument)
      .where(eq(dokument.id, dokumentId)),
  );
  if (d?.art !== "pdf") return 0;
  let ergebnis;
  try {
    ergebnis = await einlesen(d.dateiname, await ablage.lesen(personId, dokumentId), PDF, BILDREGELN, {
      ...d,
      bildseiten: null,
    });
  } catch (fehler) {
    if (fehler instanceof DateiUnlesbar) return 0;
    throw fehler;
  }
  // Die Rolle der App darf Seiten nicht ändern, nur löschen und anlegen. Darum ersetzt sie jede abweichende Seite
  // und legt ihre Bildbeschreibung und ihre Abschnitte, die mit der Seite verschwinden, unverändert wieder an. Die
  // Embeddings bleiben gültig, denn der Text ändert sich nur in den Zeilenumbrüchen.
  return alsPerson(db, personId, async (tx) => {
    const alt = await tx.select().from(seite).where(eq(seite.dokumentId, dokumentId));
    const neu = new Map(ergebnis.seiten.map((s) => [s.nr, s.text]));
    let geaendert = 0;
    for (const s of alt) {
      const text = neu.get(s.nr);
      if (text === undefined || text === s.text) continue;
      const nurDiese = and(eq(seite.dokumentId, dokumentId), eq(seite.nr, s.nr));
      const beschreibung = await tx
        .select()
        .from(bildbeschreibung)
        .where(and(eq(bildbeschreibung.dokumentId, dokumentId), eq(bildbeschreibung.nr, s.nr)));
      const abschnitte = await tx
        .select()
        .from(abschnitt)
        .where(and(eq(abschnitt.dokumentId, dokumentId), eq(abschnitt.nr, s.nr)));
      await tx.delete(seite).where(nurDiese);
      await tx.insert(seite).values({ ...s, text });
      if (beschreibung.length > 0) await tx.insert(bildbeschreibung).values(beschreibung);
      if (abschnitte.length > 0) await tx.insert(abschnitt).values(abschnitte.map((x) => ({ ...x, bis: x.von === 0 && x.bis === s.text.length ? text.length : x.bis })));
      geaendert++;
    }
    return geaendert;
  });
}

/**
 * Liest ein schon eingelesenes Dokument aus Text oder Transkript neu ein und ersetzt seine Seiten durch Seiten nach
 * den aktuellen Regeln, `SEITENREGELN`. Seitenzahl und Inhaltsverzeichnis folgen den neuen Seiten. Belege auf alte
 * Seiten ziehen nicht um, das wünscht der Nutzer so (Ticket 62). Falsch bei PDFs, gelöschten und unlesbaren Dokumenten.
 */
export async function textseitenErneuern(
  { db, ablage }: { db: Datenbank; ablage: Ablage },
  { dokumentId, personId }: EinleseAuftrag,
): Promise<boolean> {
  const [d] = await alsPerson(db, personId, (tx) =>
    tx
      .select({
        dateiname: dokument.dateiname,
        art: dokument.art,
        zeitstempelformat: dokument.zeitstempelformat,
        zeitstempelBeispiel: dokument.zeitstempelBeispiel,
        zeitstempelPosition: dokument.zeitstempelPosition,
      })
      .from(dokument)
      .where(eq(dokument.id, dokumentId)),
  );
  if (!d || d.art === "pdf") return false;
  let ergebnis;
  try {
    ergebnis = await einlesen(d.dateiname, await ablage.lesen(personId, dokumentId), d);
  } catch (fehler) {
    if (fehler instanceof DateiUnlesbar) return false;
    throw fehler;
  }
  const { seiten, inhaltsverzeichnis } = ergebnis;
  // Text und Transkripte haben keine Bilder, also auch keine Bildbeschreibungen, die mit den Seiten verschwänden.
  await alsPerson(db, personId, async (tx) => {
    await tx.delete(seite).where(eq(seite.dokumentId, dokumentId));
    for (let i = 0; i < seiten.length; i += 500) {
      await tx.insert(seite).values(seiten.slice(i, i + 500).map((s) => ({ ...s, personId, dokumentId })));
    }
    await tx
      .update(dokument)
      .set({ seitenzahl: seiten.length, inhaltsverzeichnis, seitenregeln: SEITENREGELN })
      .where(eq(dokument.id, dokumentId));
  });
  return true;
}

/**
 * Beim Start von turned: Gibt jedem eingelesenen Text und Transkript, dessen Seiten nach älteren Regeln geteilt sind,
 * die Seiten nach den aktuellen (Ticket 62). Dokumente nach aktuellen Regeln liest sie nicht neu ein. Die Liste über
 * alle Personen hinweg liest sie als Superuser über `verwaltungUrl`, gelesen und geschrieben wird danach unter
 * Row-Level Security als die Person des Dokuments. Ein Fehler bei einem Dokument hält die anderen nicht auf, das
 * Dokument kommt beim nächsten Start wieder dran. Gibt die Zahl der neu geteilten Dokumente zurück.
 */
export async function textseitenNachholen({
  db,
  ablage,
  verwaltungUrl,
}: {
  db: Datenbank;
  ablage: Ablage;
  verwaltungUrl: string;
}): Promise<number> {
  const verwaltung = new pg.Client({ connectionString: verwaltungUrl });
  await verwaltung.connect();
  let auftraege: EinleseAuftrag[];
  try {
    const { rows } = await verwaltung.query<EinleseAuftrag>(
      `SELECT id AS "dokumentId", person_id AS "personId" FROM dokument
       WHERE art IN ('text', 'transkript') AND status = 'bereit' AND seitenregeln IS DISTINCT FROM $1`,
      [SEITENREGELN],
    );
    auftraege = rows;
  } finally {
    await verwaltung.end();
  }
  let erneuert = 0;
  for (const auftrag of auftraege) {
    try {
      if (await textseitenErneuern({ db, ablage }, auftrag)) erneuert++;
    } catch (fehler) {
      console.error(`Seiten von Dokument ${auftrag.dokumentId} nicht erneuert:`, fehler instanceof Error ? fehler.message : fehler);
    }
  }
  return erneuert;
}
