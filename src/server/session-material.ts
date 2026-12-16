import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { Bedeutung } from "./bedeutung";
import type { AppDb, Datenbank } from "./db/client";
import { bildbeschreibung, dokument, nachricht, seite } from "./db/schema";
import type { VerlaufsEintrag, Werkzeuge } from "./gateway";
import { SEITEN_GANZ } from "./lernziele";
import { materialWerkzeuge, seiteAlsText } from "./material-werkzeuge";
import { dokumenteLesen, type SessionDokument } from "./session-dokumente";
import type { VerlaufRolle } from "../shared/schemas";
import { seitenAngabe } from "../shared/seitenbereich";

// Das Material im Gespräch der Session, Ticket 174. Siehe 01-architektur.md, "Prompt-Caching": Jedes Dokument kommt einmal
// in den gespeicherten Verlauf und bleibt dort. Ein neues Dokument hängt der Code an. Ein ausgeschaltetes lässt er beim
// Senden weg. So bleibt der Anfang der Anfrage Byte für Byte gleich, bis die Person einen Schalter umlegt, und ein wieder
// eingeschaltetes Dokument steht an seiner alten Stelle.

/**
 * Ob Turny in dieser Session Seiten selbst holt: über `SEITEN_GANZ` Seiten zusammen. Ausgeschaltete und entfernte Dokumente
 * zählen mit, so wechselt die Antwort höchstens einmal, und Verweise einer Kompaktierung bleiben einlösbar.
 */
async function holtSelbst(tx: AppDb, dokumente: SessionDokument[]): Promise<boolean> {
  const bereit = dokumente.filter((d) => d.bereit).map((d) => d.id);
  if (bereit.length === 0) return false;
  const [zeile] = await tx.select({ n: count() }).from(seite).where(inArray(seite.dokumentId, bereit));
  return (zeile?.n ?? 0) > SEITEN_GANZ;
}

/**
 * Das Material als Text, pro Dokument Kürzel und Name. Bis `SEITEN_GANZ` Seiten jede Seite hinter ihrer Marke wie
 * [D1 S. 3], in Transkripten jede Zeitmarke an ihrer Stelle, etwa [D2 00:12:30]. Darüber nur das Inhaltsverzeichnis
 * jedes Dokuments mit seiner Seitenzahl. Die Seiten holt Turny dann mit "Suche" und "Seiten lesen" (ADR 0004,
 * Ergänzung vom 09.12.2026).
 */
async function materialText(tx: AppDb, dokumente: SessionDokument[], nurVerzeichnis: boolean): Promise<string> {
  const ids = dokumente.map((d) => d.id);
  if (nurVerzeichnis) {
    const zeilen = await tx
      .select({
        id: dokument.id,
        seitenzahl: dokument.seitenzahl,
        ersteSeite: dokument.ersteSeite,
        inhaltsverzeichnis: dokument.inhaltsverzeichnis,
      })
      .from(dokument)
      .where(inArray(dokument.id, ids));
    return dokumente
      .map((d) => {
        const z = zeilen.find((x) => x.id === d.id);
        const eintraege = (z?.inhaltsverzeichnis ?? []).map(
          (e) => `${"  ".repeat(e.ebene - 1)}- S. ${String(e.seite)} ${e.titel}`,
        );
        const angabe = seitenAngabe({ seitenzahl: z?.seitenzahl ?? 0, ersteSeite: z?.ersteSeite ?? 1 });
        return [`Dokument ${d.kurz}: ${d.dateiname}, ${angabe}`, "Inhaltsverzeichnis:", ...eintraege].join("\n");
      })
      .join("\n\n");
  }
  const seiten = await tx
    .select({
      dokumentId: seite.dokumentId,
      nr: seite.nr,
      text: seite.text,
      zeitmarken: seite.zeitmarken,
      bild: bildbeschreibung.text,
    })
    .from(seite)
    .leftJoin(bildbeschreibung, and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)))
    .where(inArray(seite.dokumentId, ids))
    .orderBy(asc(seite.nr));
  return dokumente
    .map((d) =>
      [
        `Dokument ${d.kurz}: ${d.dateiname}`,
        ...seiten.filter((s) => s.dokumentId === d.id).map((s) => seiteAlsText(d, s)),
      ].join("\n\n"),
    )
    .join("\n\n");
}

/** Das Kürzel in der Kopfzeile, mit der `materialText` ein Dokument beginnt. */
const KOPF = /^Dokument (D\d+): /;

/** Die Abschnitte einer Nachricht aus `materialText`, je Dokument einer. */
function abschnitte(text: string): string[] {
  return text.split(/\n\n(?=Dokument D\d+: )/);
}

/**
 * Hängt jedes eingeschaltete Dokument an den Verlauf, das dort noch fehlt: beim ersten Turn alle, später ein
 * hinzugefügtes. Der Aufrufer hält die Sperre auf dem laufenden Schritt, so schreiben zwei Anfragen nicht doppelt.
 */
export async function materialNachtragen(tx: AppDb, ort: { personId: string; sessionId: string }): Promise<void> {
  const dokumente = await dokumenteLesen(tx, ort.sessionId);
  const zeilen = await tx
    .select({ text: nachricht.text })
    .from(nachricht)
    .where(and(eq(nachricht.sessionId, ort.sessionId), eq(nachricht.rolle, "material")));
  const da = new Set(zeilen.flatMap((z) => abschnitte(z.text)).map((a) => KOPF.exec(a)?.[1]));
  const fehlt = dokumente.filter((d) => d.bereit && d.an && !da.has(d.kurz));
  if (fehlt.length === 0) return;
  const text = await materialText(tx, fehlt, await holtSelbst(tx, dokumente));
  await tx.insert(nachricht).values({ ...ort, schrittId: null, rolle: "material", text, art: null });
}

/**
 * Was Turny von einem Eintrag des Verlaufs liest, wenn nur die Dokumente `an` eingeschaltet sind. Betrifft Material,
 * gelesene Seiten, Suchtreffer und die Verweise der Kompaktierung. Das Gespräch bleibt ganz. null: nichts.
 */
export function nurDokumente(an: ReadonlySet<string>): (e: VerlaufsEintrag) => VerlaufsEintrag | null {
  const bleibt = (kurz: string | undefined) => kurz === undefined || an.has(kurz);
  const gefiltert = (text: string): string | null => {
    if (KOPF.test(text)) {
      const teile = abschnitte(text).filter((a) => bleibt(KOPF.exec(a)?.[1]));
      return teile.length === 0 ? null : teile.join("\n\n");
    }
    const gelesen = /^Gelesen: (D\d+) /.exec(text);
    if (gelesen) return bleibt(gelesen[1]) ? text : null;
    if (text.startsWith("Hier stand früher ")) {
      const neu = text.replace(/\[(D\d+) S\. \d+\] ?/g, (marke, kurz: string) => (bleibt(kurz) ? marke : ""));
      return /\[D\d+ S\. \d+\]/.test(neu) ? neu : null;
    }
    const [kopf = "", ...treffer] = text.split(/\n(?=\[D\d+ S\. \d+\] )/);
    const uebrig = treffer.filter((z) => bleibt(/^\[(D\d+) /.exec(z)?.[1]));
    return treffer.length > 0 && uebrig.length === 0 ? null : [kopf, ...uebrig].join("\n");
  };
  return (e) => {
    if (e.rolle !== "material" && e.rolle !== "suchtreffer") return e;
    const text = gefiltert(e.text);
    return text === null ? null : { ...e, text };
  };
}

/**
 * Turnys Werkzeuge im eingeschalteten Material der Session, leer, wenn das Material ganz im Verlauf steht. Jedes Ergebnis
 * speichert der Code als Nachricht im Verlauf, Suchtreffer mit Rolle `suchtreffer`, gelesene Seiten mit Rolle
 * `material`. So steht es in späteren Turns vor Turnys Antwort, ohne dass Turny es noch einmal holt. Beide sehen nur
 * Dokumente der Session, unter Row-Level Security als die Person.
 */
export async function werkzeugeDerSession(
  db: Datenbank,
  tx: AppDb,
  ort: { personId: string; sessionId: string; schrittId: string },
  dokumente: SessionDokument[],
  bedeutung: Bedeutung | null,
): Promise<{ werkzeuge?: Werkzeuge }> {
  const an = dokumente.filter((d) => d.bereit && d.an);
  if (an.length === 0 || !(await holtSelbst(tx, dokumente))) return {};
  return {
    werkzeuge: materialWerkzeuge(db, ort.personId, an, bedeutung, {
      wo: "in dieser Session",
      sessionId: ort.sessionId,
      ablegen: (t, rolle: VerlaufRolle, text) => t.insert(nachricht).values({ ...ort, rolle, text, art: null }),
    }),
  };
}
