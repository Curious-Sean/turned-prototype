import { Hono } from "hono";
import { and, asc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { DienstschluesselStand, Sprache } from "../shared/schemas";
import { uebersetzen } from "../shared/woerterbuch";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { dienstschluessel as dienstschluesselTabelle, dokument, eigenerSchluessel as eigenerSchluesselTabelle, mitschrift, notiz, notizBild, person, session } from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import type { Dienstschluessel } from "./dienstschluessel";
import type { EigenerSchluessel } from "./eigener-schluessel";
import type { Angemeldet } from "./http";
import { dateiname, eindeutig, entfernteBilder, notizenAlsBaum, notizFuerObsidian, type MitQuelle } from "./notiz-export";
import { mitPapierkorb, papierkorbLesen } from "./papierkorb";
import { zipPacken, type ZipEintrag } from "./zip";

/**
 * "Daten herunterladen" in den Einstellungen (Ticket 40, 04-oberflaeche.md, "Einstellungen"; 05-transparenz-datenschutz.md,
 * "Herausgabe"). Liest alles als die Person, unter Row-Level Security, und legt es in Ordner:
 * - `Tabellen/<tabelle>.json`: jede Tabelle mit Spalte `person_id`, dazu `person`, nur die Zeilen der Person und nur die
 *   Spalten, die turned_app lesen darf. So fehlen Passwort und Sitzungen; eine neue Tabelle kommt ohne Änderung hier mit.
 * - `Mitschriften/<Session>.md`: jede Mitschrift als Markdown, wie der Reiter "Mitschrift" sie zum Bearbeiten zeigt. Auch
 *   eine, die beim Löschen ihrer Session blieb (Ticket 198); sie trägt den Namen der Session im Papierkorb.
 * - `Dokumente/<Dateiname>`: jede hochgeladene Datei unter dem Namen beim Hochladen.
 * - `Notizen/`: jede eigene Notiz so, wie "Als MD und PNG" sie liefert (Ticket 107), in ihrer Ordnerstruktur (Ticket 98)
 *   wie "Als MD und PNG herunterladen" an einem Ordner. Notizen unter "Nicht zugeordnet" liegen direkt darin. Gleichnamige Dateien im
 *   selben Ordner, etwa "Bild 1.png" zweier Notizen, bekommen eine Nummer.
 * - `Papierkorb/`: alles, was im Papierkorb liegt, siehe `papierkorb` (Ticket 193).
 *
 * Ausnahme `eigener_schluessel` (Ticket 51): Die Datei enthält den Schlüssel nicht, auch nicht verschlüsselt, nur Anbieter,
 * Modelle, die letzten vier Zeichen und den Zeitpunkt der Änderung (entschieden am 14.12.2026 vom Gründer,
 * 05-transparenz-datenschutz.md, "Herausgabe"). Die letzten vier Zeichen fehlen, wenn der Server den Schlüssel nicht
 * entschlüsseln kann, etwa ohne SCHLUESSEL_GEHEIMNIS. Ebenso `dienstschluessel` (Ticket 202): nur Dienst, die letzten
 * vier Zeichen und der Zeitpunkt der Änderung.
 */
export async function datenExport(
  db: Datenbank,
  ablage: Ablage,
  personId: string,
  eigenerSchluessel?: Pick<EigenerSchluessel, "lesen">,
  dienstschluessel?: Pick<Dienstschluessel, "lesen">,
): Promise<ZipEintrag[]> {
  const zugang = eigenerSchluessel ? (await eigenerSchluessel.lesen(personId)).stand : undefined;
  const dienste = dienstschluessel ? await dienstschluessel.lesen(personId) : undefined;
  const endung = zugang?.modus === "eigenerSchluessel" && zugang.endung !== "" ? zugang.endung : null;
  return alsPerson(db, personId, async (tx) => {
    const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
    const sprache = p?.sprache ?? "de";
    const unbenannt = uebersetzen(sprache, "notiz.unbenannt");
    const zeilen = await tabellenLesen(tx, personId);
    const schluessel: ZipEintrag = {
      pfad: "Tabellen/eigener_schluessel.json",
      daten: alsJson(await schluesselAngaben(tx, endung)),
    };
    return [
      ...tabellenDateien(zeilen, "Tabellen/"),
      ...(zeilen.has("eigener_schluessel") ? [schluessel] : []),
      ...(zeilen.has("dienstschluessel") ? [{ pfad: "Tabellen/dienstschluessel.json", daten: alsJson(await dienstAngaben(tx, dienste)) }] : []),
      ...(await mitPapierkorb(tx, () => mitschriften(tx, ablage, personId, unbenannt, isNull(mitschrift.geloeschtAm), "Mitschriften/"))),
      ...(await dokumente(tx, ablage, personId, undefined, "Dokumente/")),
      ...(await notizen(tx, ablage, personId, unbenannt)),
      ...(await papierkorb(tx, ablage, personId, sprache, unbenannt, zeilen)),
    ].map(({ pfad, daten }) => ({ pfad, daten }));
  });
}

/**
 * Ticket 193: "Papierkorb/" enthält alles, was im Papierkorb liegt und noch nicht endgültig gelöscht ist, im Format von
 * ausserhalb (entschieden am 15.12.2026 vom Gründer, 02-datenmodell.md, "Zugriffsregeln"):
 * - `Tabellen/`: die Zeilen, die nur mit sichtbarem Papierkorb lesbar sind, auch die, die mit einem Thema oder einer
 *   Session verborgen sind, etwa Lernziele oder das Gespräch. Die geleerte Zeile einer Session (Ticket 198) ist
 *   endgültig gelöscht und fehlt.
 * - `Mitschriften/`, `Dokumente/`: was selbst im Papierkorb liegt.
 * - `Notizen/`: jede Notiz im Papierkorb in ihrer Ordnerstruktur, dazu jedes aus dem Text gelöschte Bild (Ticket 192)
 *   als "<Notiz> Bild 1.png" neben dem Ort seiner Notiz.
 * - `Papierkorb.json`: die Einträge der Ansicht "Papierkorb" mit dem Datum des Löschens und den Dateien, die zu ihnen
 *   gehören, auch denen, die mit ihnen gingen.
 */
async function papierkorb(
  tx: AppDb,
  ablage: Ablage,
  personId: string,
  sprache: Sprache,
  unbenannt: string,
  sichtbar: Map<string, unknown[]>,
): Promise<ZipEintrag[]> {
  const eintraege = await papierkorbLesen(tx);
  return mitPapierkorb(tx, async () => {
    const alle = await tabellenLesen(tx, personId);
    const verborgen = new Map<string, unknown[]>();
    for (const [tabelle, zeilen] of alle) {
      if (SCHLUESSELTABELLEN.has(tabelle)) continue;
      const uebrig = ohne(zeilen, sichtbar.get(tabelle) ?? []).filter(
        (z) => tabelle !== "session" || (z as { geleert_am?: unknown }).geleert_am == null,
      );
      if (uebrig.length > 0) verborgen.set(tabelle, uebrig);
    }
    const dateien: MitQuelle[] = [
      ...(await mitschriften(tx, ablage, personId, unbenannt, isNotNull(mitschrift.geloeschtAm), "Papierkorb/Mitschriften/")),
      ...(await dokumente(tx, ablage, personId, isNotNull(dokument.geloeschtAm), "Papierkorb/Dokumente/")),
      ...(await papierkorbNotizen(tx, ablage, personId, unbenannt)),
    ];
    const wurzel = await wurzelnLesen(tx);
    const liste = eintraege.map((e) => ({
      art: e.art,
      id: e.id,
      titel: e.titel,
      geloescht_am: e.geloeschtAm,
      dateien: dateien.filter((d) => d.quelle !== undefined && (wurzel.get(d.quelle) ?? d.quelle) === e.id).map((d) => d.pfad),
    }));
    return [...tabellenDateien(verborgen, "Papierkorb/Tabellen/"), ...dateien, { pfad: "Papierkorb/Papierkorb.json", daten: alsJson(liste) }];
  });
}

/** `zeilen` ohne je eine gleiche Zeile aus `abzug`, verglichen als JSON. */
function ohne(zeilen: unknown[], abzug: unknown[]): unknown[] {
  const zaehler = new Map<string, number>();
  for (const z of abzug) zaehler.set(JSON.stringify(z), (zaehler.get(JSON.stringify(z)) ?? 0) + 1);
  return zeilen.filter((z) => {
    const n = zaehler.get(JSON.stringify(z)) ?? 0;
    if (n > 0) zaehler.set(JSON.stringify(z), n - 1);
    return n === 0;
  });
}

/**
 * Für Notizen, Dokumente und Mitschriften im Papierkorb: die ID des Eintrags, mit dem sie gingen. Ein Bild gehört zu
 * seiner Notiz, wenn sie im Papierkorb liegt, sonst ist es selbst der Eintrag.
 */
async function wurzelnLesen(tx: AppDb): Promise<Map<string, string>> {
  const wurzel = new Map<string, string>();
  for (const t of [notiz, dokument, mitschrift] as const) {
    const zeilen = await tx.select({ id: t.id, mit: t.geloeschtMit }).from(t).where(isNotNull(t.geloeschtAm));
    for (const z of zeilen) wurzel.set(z.id, z.mit ?? z.id);
  }
  const bilder = await tx
    .select({ id: notizBild.id, notizId: notizBild.notizId })
    .from(notizBild)
    .innerJoin(notiz, eq(notiz.id, notizBild.notizId))
    .where(and(isNotNull(notizBild.entferntAm), isNotNull(notiz.geloeschtAm)));
  for (const b of bilder) wurzel.set(b.id, wurzel.get(b.notizId) ?? b.notizId);
  return wurzel;
}

async function papierkorbNotizen(tx: AppDb, ablage: Ablage, personId: string, unbenannt: string): Promise<MitQuelle[]> {
  const imPapierkorb = new Set((await tx.select({ id: notiz.id }).from(notiz).where(isNotNull(notiz.geloeschtAm))).map((n) => n.id));
  const baum = await notizenAlsBaum(tx, ablage, personId, null, unbenannt, async (id, belegt) => {
    const ganz = imPapierkorb.has(id) ? ((await notizFuerObsidian(tx, ablage, personId, id, unbenannt, belegt))?.dateien ?? []) : [];
    return [...ganz.map((d) => ({ ...d, quelle: id })), ...(await entfernteBilder(tx, ablage, personId, id, unbenannt, belegt))];
  });
  return (baum ?? []).map((d) => ({ ...d, pfad: `Papierkorb/Notizen/${d.pfad}` }));
}

const alsJson = (wert: unknown) => new TextEncoder().encode(`${JSON.stringify(wert, null, 2)}\n`);

function tabellenDateien(zeilen: Map<string, unknown[]>, ordner: string): ZipEintrag[] {
  return [...zeilen]
    .filter(([tabelle]) => !SCHLUESSELTABELLEN.has(tabelle))
    .map(([tabelle, z]) => ({ pfad: `${ordner}${tabelle}.json`, daten: alsJson(z) }));
}

/** Tabellen mit gespeicherten Schlüsseln. Ihre Zeilen kommen nur ohne den Schlüssel in den Export, siehe `datenExport`. */
const SCHLUESSELTABELLEN = new Set(["eigener_schluessel", "dienstschluessel"]);

/**
 * Ticket 393: Spalten mit einem Geheimnis der Person. Die Zeile kommt in den Export, die Spalte nicht: Der iCal-Link
 * gibt jedem, der ihn hat, Lesezugriff auf den Kalender, wie ein API-Schlüssel (Vorschlag von Fable). Ticket 584: `geheimnis` enthält die Token der Anmeldung mit ChatGPT.
 */
const GEHEIME_SPALTEN: Partial<Record<string, string[]>> = { externer_kalender: ["link"], chatgpt_zugang: ["geheimnis"], lokaler_zugang: ["schluessel"] };

/** Die Zeilen jeder Tabelle mit Daten der Person, siehe `datenExport`. Tabellen in `SCHLUESSELTABELLEN` stehen leer darin. */
async function tabellenLesen(tx: AppDb, personId: string): Promise<Map<string, unknown[]>> {
  const { rows } = await tx.execute<{ tabelle: string; spalten: string[] }>(sql`
    SELECT c.table_name AS tabelle, array_agg(c.column_name::text ORDER BY c.ordinal_position) AS spalten
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND has_column_privilege(format('public.%I', c.table_name), c.column_name, 'SELECT')
      AND (c.table_name = 'person' OR EXISTS (
        SELECT 1 FROM information_schema.columns p
        WHERE p.table_schema = 'public' AND p.table_name = c.table_name AND p.column_name = 'person_id'))
    GROUP BY c.table_name
    ORDER BY c.table_name`);
  const ergebnis = new Map<string, unknown[]>();
  for (const { tabelle, spalten } of rows) {
    const schluessel = tabelle === "person" ? "id" : "person_id";
    if (!spalten.includes(schluessel)) continue;
    if (SCHLUESSELTABELLEN.has(tabelle)) {
      ergebnis.set(tabelle, []);
      continue;
    }
    const auswahl = sql.join(
      spalten.filter((s) => !(GEHEIME_SPALTEN[tabelle] ?? []).includes(s)).map((s) => sql.identifier(s)),
      sql`, `,
    );
    const { rows: gelesen } = await tx.execute<{ zeilen: unknown[] | null }>(sql`
      SELECT coalesce(json_agg(x), '[]'::json) AS zeilen
      FROM (SELECT ${auswahl} FROM ${sql.identifier(tabelle)} WHERE ${sql.identifier(schluessel)} = ${personId}) x`);
    ergebnis.set(tabelle, gelesen[0]?.zeilen ?? []);
  }
  return ergebnis;
}

/** Die Zeile aus `eigener_schluessel` ohne den Schlüssel selbst, siehe `datenExport`. */
async function schluesselAngaben(tx: AppDb, endung: string | null) {
  const zeilen = await tx.select().from(eigenerSchluesselTabelle);
  return zeilen.map((z) => ({
    anbieter: z.anbieter,
    modell_gut: z.modellGut,
    modell_guenstig: z.modellGuenstig,
    endung,
    geaendert_am: z.geaendertAm.toISOString(),
  }));
}

/** Die Zeilen aus `dienstschluessel` ohne den Schlüssel selbst, siehe `datenExport`. */
async function dienstAngaben(tx: AppDb, stand: DienstschluesselStand | undefined) {
  const zeilen = await tx.select().from(dienstschluesselTabelle);
  return zeilen.map((z) => ({
    dienst: z.dienst,
    ...(z.modell === null ? {} : { modell: z.modell }),
    endung: stand?.[z.dienst]?.endung || null,
    geaendert_am: z.geaendertAm.toISOString(),
  }));
}

/**
 * Die Mitschriften, die `bedingung` trifft, als Markdown unter `ordner`, mit Bildern und Skizzen wie "Als MD und PNG"
 * (Ticket 204). Läuft bei sichtbarem Papierkorb: Eine Mitschrift, die beim Löschen ihrer Session blieb, trägt den Namen
 * der Session im Papierkorb (Ticket 198).
 */
async function mitschriften(tx: AppDb, ablage: Ablage, personId: string, unbenannt: string, bedingung: SQL, ordner: string): Promise<MitQuelle[]> {
  const zeilen = await tx
    .select({ id: mitschrift.id, notizId: notiz.id })
    .from(mitschrift)
    .innerJoin(session, eq(session.id, mitschrift.sessionId))
    .innerJoin(notiz, eq(notiz.mitschriftId, mitschrift.id))
    .where(bedingung)
    .orderBy(asc(session.angelegtAm), asc(session.id));
  const belegt = new Set<string>();
  const eintraege: MitQuelle[] = [];
  for (const m of zeilen) {
    const gelesen = await notizFuerObsidian(tx, ablage, personId, m.notizId, unbenannt, belegt);
    for (const d of gelesen?.dateien ?? []) eintraege.push({ ...d, quelle: m.id, pfad: `${ordner}${d.pfad}` });
  }
  return eintraege;
}

async function dokumente(tx: AppDb, ablage: Ablage, personId: string, bedingung: SQL | undefined, ordner: string): Promise<MitQuelle[]> {
  const zeilen = await tx
    .select({ id: dokument.id, dateiname: dokument.dateiname })
    .from(dokument)
    .where(bedingung)
    .orderBy(asc(dokument.hochgeladenAm), asc(dokument.id));
  const vergeben = new Set<string>();
  const eintraege: MitQuelle[] = [];
  for (const d of zeilen) {
    const ganz = dateiname(d.dateiname) || "Dokument";
    const punkt = ganz.lastIndexOf(".");
    const [stamm, endung] = punkt > 0 ? [ganz.slice(0, punkt), ganz.slice(punkt)] : [ganz, ""];
    let daten: Uint8Array;
    try {
      daten = await ablage.lesen(personId, d.id);
    } catch (fehler) {
      // Ein Upload, der vor dem Speichern der Datei abbrach, hat keine. Der Rest des Exports soll trotzdem kommen.
      if ((fehler as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw fehler;
    }
    const name = eindeutig(stamm, vergeben, endung);
    eintraege.push({ quelle: d.id, pfad: `${ordner}${name}${endung}`, daten });
  }
  return eintraege;
}

async function notizen(tx: AppDb, ablage: Ablage, personId: string, unbenannt: string): Promise<ZipEintrag[]> {
  const baum = (await notizenAlsBaum(tx, ablage, personId, null, unbenannt)) ?? [];
  return baum.map((d) => ({ pfad: `Notizen/${d.pfad}`, daten: d.daten }));
}

/** GET /api/export: das ZIP mit allen Daten der Person, benannt nach dem Tag des Exports. */
export function exportRouten({
  db,
  ablage,
  eigenerSchluessel,
  dienstschluessel,
}: {
  db: Datenbank;
  ablage: Ablage;
  eigenerSchluessel?: EigenerSchluessel;
  dienstschluessel?: Dienstschluessel;
}) {
  const routen = new Hono<Angemeldet>();
  routen.get("/export", async (c) => {
    const eintraege = await datenExport(db, ablage, c.var.personId, eigenerSchluessel, dienstschluessel);
    const tag = new Date().toISOString().slice(0, 10);
    return c.body(zipPacken(eintraege), 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="turned-daten-${tag}.zip"`,
    });
  });
  return routen;
}
