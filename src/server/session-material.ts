import { and, asc, eq, inArray } from "drizzle-orm";
import type { Bedeutung } from "./bedeutung";
import type { AppDb, Datenbank } from "./db/client";
import { bildbeschreibung, dokument, nachricht, seite } from "./db/schema";
import type { VerlaufsEintrag, Werkzeuge } from "./gateway";
import { zuGrossFuerKontext } from "./material";
import { BILD_FEHLT, seitenLesenIn } from "./dokumente/seiten";
import { materialWerkzeuge } from "./material-werkzeuge";
import { bilderAlsText, dokumenteAlsText, dokumenteIm, fehlendeBilderIm, gelesenAlsText, gelesenIm, nurDokumenteIm, seiteAlsText, verzeichnisAlsText } from "./materialtext";
import { suchen } from "./suche";
import { dokumenteLesen, type SessionDokument } from "./session-dokumente";
import type { VerlaufRolle } from "../shared/schemas";

// Das Material im Gespräch der Session, Ticket 174. Siehe 01-architektur.md, "Prompt-Caching": Jedes Dokument kommt einmal
// in den gespeicherten Verlauf und bleibt dort. Ein neues Dokument hängt der Code an. Ein ausgeschaltetes lässt er beim
// Senden weg. So bleibt der Anfang der Anfrage Byte für Byte gleich, bis die Person einen Schalter umlegt, und ein wieder
// eingeschaltetes Dokument steht an seiner alten Stelle.

/**
 * Ob Turny in dieser Session Seiten selbst holt. Ausgeschaltete und entfernte Dokumente zählen mit, so wechselt die
 * Antwort höchstens einmal, und Verweise einer Kompaktierung bleiben einlösbar.
 */
async function holtSelbst(tx: AppDb, dokumente: SessionDokument[]): Promise<boolean> {
  return zuGrossFuerKontext(tx, dokumente.filter((d) => d.bereit).map((d) => d.id));
}

/**
 * Das Material als Text, pro Dokument Kürzel und Name. Bis `ZEICHEN_GANZ` Zeichen jede Seite hinter ihrer Marke wie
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
        originalseiten: dokument.originalseiten,
        inhaltsverzeichnis: dokument.inhaltsverzeichnis,
      })
      .from(dokument)
      .where(inArray(dokument.id, ids));
    return verzeichnisAlsText(
      dokumente.map((d) => {
        const z = zeilen.find((x) => x.id === d.id);
        return {
          ...d,
          seitenzahl: z?.seitenzahl ?? 0,
          ersteSeite: z?.ersteSeite ?? 1,
          originalseiten: z?.originalseiten,
          inhaltsverzeichnis: z?.inhaltsverzeichnis ?? [],
        };
      }),
    );
  }
  const seiten = await tx
    .select({
      dokumentId: seite.dokumentId,
      nr: seite.nr,
      text: seite.text,
      zeitmarken: seite.zeitmarken,
      bild: bildbeschreibung.text,
      bildFehlt: BILD_FEHLT,
    })
    .from(seite)
    .leftJoin(bildbeschreibung, and(eq(bildbeschreibung.dokumentId, seite.dokumentId), eq(bildbeschreibung.nr, seite.nr)))
    .where(inArray(seite.dokumentId, ids))
    .orderBy(asc(seite.nr));
  return dokumenteAlsText(dokumente.map((d) => ({ ...d, seiten: seiten.filter((s) => s.dokumentId === d.id) })));
}

/**
 * Hängt jedes eingeschaltete Dokument an den Verlauf, das dort noch fehlt: beim ersten Turn alle, später ein
 * hinzugefügtes. Dazu die Beschreibungen der Bilder, die beim Anhängen noch nicht gelesen waren (Ticket 800). Der Aufrufer hält die Sperre auf dem laufenden Schritt, so schreiben zwei Anfragen nicht doppelt.
 */
export async function materialNachtragen(tx: AppDb, ort: { personId: string; sessionId: string }): Promise<void> {
  const dokumente = await dokumenteLesen(tx, ort.sessionId);
  const zeilen = await tx
    .select({ text: nachricht.text })
    .from(nachricht)
    .where(and(eq(nachricht.sessionId, ort.sessionId), eq(nachricht.rolle, "material")))
    .orderBy(asc(nachricht.zeitpunkt), asc(nachricht.id));
  const da = new Set(zeilen.flatMap((z) => dokumenteIm(z.text)));
  const fehlt = dokumente.filter((d) => d.bereit && d.an && !da.has(d.kurz));
  const neu: string[] = [];
  const ohneBild = fehlendeBilderIm(zeilen.map((z) => z.text));
  for (const d of dokumente.filter((d) => d.an)) {
    const seiten = [...(ohneBild.get(d.kurz) ?? [])];
    if (seiten.length === 0) continue;
    const bilder = await tx
      .select({ nr: bildbeschreibung.nr, text: bildbeschreibung.text })
      .from(bildbeschreibung)
      .where(and(eq(bildbeschreibung.dokumentId, d.id), inArray(bildbeschreibung.nr, seiten)))
      .orderBy(asc(bildbeschreibung.nr));
    if (bilder.length > 0) neu.push(bilderAlsText(d.kurz, bilder));
  }
  if (fehlt.length > 0) neu.push(await materialText(tx, fehlt, await holtSelbst(tx, dokumente)));
  for (const text of neu) await tx.insert(nachricht).values({ ...ort, schrittId: null, rolle: "material", text, art: null });
}

/**
 * Was Turny von einem Eintrag des Verlaufs liest, wenn nur die Dokumente `an` eingeschaltet sind. Betrifft Material,
 * gelesene Seiten, Suchtreffer und die Verweise der Kompaktierung. Das Gespräch bleibt ganz. null: nichts.
 */
export function nurDokumente(an: ReadonlySet<string>): (e: VerlaufsEintrag) => VerlaufsEintrag | null {
  return (e) => {
    if (e.rolle !== "material" && e.rolle !== "suchtreffer") return e;
    const text = nurDokumenteIm(e.text, an);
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

/** Ticket 400: Höchstens so viele neue Seiten holt der Code für die Frage zum Zusammenhang in den Verlauf. */
export const SEITEN_FUER_ZUSAMMENHANG = 12;

/** Die Seiten, die schon als "Gelesen:" im Verlauf der Session stehen, als Marken wie "D1 S. 5". */
async function gelesenImVerlauf(tx: AppDb, sessionId: string): Promise<Set<string>> {
  const zeilen = await tx
    .select({ text: nachricht.text })
    .from(nachricht)
    .where(and(eq(nachricht.sessionId, sessionId), eq(nachricht.rolle, "material")));
  const gelesen = new Set<string>();
  for (const { text } of zeilen) {
    const seiten = gelesenIm(text);
    if (!seiten) continue;
    for (let nr = seiten.von; nr <= seiten.bis; nr++) gelesen.add(`${seiten.kurz} S. ${String(nr)}`);
  }
  return gelesen;
}

/**
 * Ticket 400: Seiten für die Frage zum Zusammenhang, wenn Turny das Material über `ZEICHEN_GANZ` Zeichen selbst holt. Sucht
 * je Lernziel mit seinem Wortlaut die beste Seite in den eingeschalteten Dokumenten. Seiten, die noch nicht im Verlauf
 * stehen, legt der Code wie "Seiten lesen" als "Gelesen:" in den Verlauf, so braucht Turny für diese Frage kein Werkzeug.
 * Gibt je Kurznummer die Marken zurück, etwa ["D1 S. 10"]. Leer, wenn das ganze Material im Verlauf steht. Gleiche
 * Seiten zählen einmal. Über `SEITEN_FUER_ZUSAMMENHANG` neue Seiten bekommt ein Lernziel keine Seite mehr.
 */
export async function seitenFuerLernziele(
  tx: AppDb,
  ort: { personId: string; sessionId: string; schrittId: string },
  dokumente: SessionDokument[],
  lernziele: { kurznummer: string; wortlaut: string }[],
  bedeutung: Bedeutung | null,
): Promise<Map<string, string[]>> {
  const marken = new Map<string, string[]>();
  const an = dokumente.filter((d) => d.bereit && d.an);
  if (an.length === 0 || lernziele.length === 0 || !(await holtSelbst(tx, dokumente))) return marken;
  const gelesen = await gelesenImVerlauf(tx, ort.sessionId);
  const neu = new Map<string, Set<number>>();
  let neue = 0;
  const sinn = bedeutung && { bedeutung, wer: { personId: ort.personId, sessionId: ort.sessionId } };
  for (const l of lernziele) {
    const [treffer] = await suchen(tx, l.wortlaut, { dokumentIds: an.map((d) => d.id) }, sinn);
    const d = treffer && an.find((x) => x.id === treffer.dokumentId);
    if (!treffer || !d) continue;
    const marke = `${d.kurz} S. ${String(treffer.seite)}`;
    const seiten = neu.get(d.id) ?? new Set<number>();
    if (!gelesen.has(marke) && !seiten.has(treffer.seite)) {
      if (neue >= SEITEN_FUER_ZUSAMMENHANG) continue;
      neue++;
      neu.set(d.id, seiten.add(treffer.seite));
    }
    marken.set(l.kurznummer, [marke]);
  }
  for (const d of an) {
    const nummern = [...(neu.get(d.id) ?? [])].sort((a, b) => a - b);
    // Je zusammenhängender Folge von Seiten ein Eintrag, wie ihn "Seiten lesen" schreibt.
    const folgen: number[][] = [];
    for (const nr of nummern) {
      const letzte = folgen.at(-1);
      if (letzte && letzte.at(-1) === nr - 1) letzte.push(nr);
      else folgen.push([nr]);
    }
    for (const folge of folgen) {
      const seiten = await seitenLesenIn(tx, d.id, folge);
      if (seiten.length === 0) continue;
      const text = gelesenAlsText(
        { kurz: d.kurz, von: seiten[0]?.nr ?? 0, bis: seiten.at(-1)?.nr ?? 0 },
        seiten.map((s) => seiteAlsText(d, { ...s, bild: s.bildbeschreibung?.text ?? null })),
      );
      await tx.insert(nachricht).values({ ...ort, rolle: "material", text, art: null });
    }
  }
  return marken;
}
