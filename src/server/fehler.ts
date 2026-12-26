import { Hono } from "hono";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { karteikarte, lernziel, nachricht, session, thema, versuch } from "./db/schema";
import { istFehlvorstellung } from "./bewertung";
import { neueKarte } from "./fsrs";
import { dokumenteLesen } from "./session-dokumente";
import { type Angemeldet, idPflicht } from "./http";
import { ausPapierkorbHolen, inPapierkorbLegen } from "./papierkorb";
import { ARTEN_MIT_PUNKTEN, punkteLesen, versucheIn, type Versuch } from "./versuch";
import type { Ergebnis, Fehler, MeinFehler, WiederholKarte } from "../shared/schemas";

/**
 * Ticket 33, "Meine Fehler" (03-lernablauf.md): alle Versuche mit Ergebnis falsch und alle Fehlvorstellungen. Eine Frage
 * mit ihren Free-Recall-Schleifen ist ein Eintrag. Er erscheint erst, wenn die Frage abgeschlossen ist, denn erst dann
 * sieht die Person die Bewertungspunkte. Ticket 164: nur Antworten aus dem Hauptgespräch, der neueste Fehler zuoberst.
 */
async function fehlerLesen(tx: AppDb, nurSession?: string, nurLernziel?: string): Promise<MeinFehler[]> {
  // Nur Sessions mit einer bewerteten Antwort, die falsch war oder sicher: Nur dort kann ein Fehler liegen.
  const hauptgespraech = await antwortenImHauptgespraech(tx, nurLernziel);
  if (hauptgespraech.size === 0) return [];
  const kandidaten = await tx
    .selectDistinct({ sessionId: versuch.sessionId })
    .from(versuch)
    .where(
      and(
        nurSession === undefined ? undefined : eq(versuch.sessionId, nurSession),
        nurLernziel === undefined ? undefined : eq(versuch.lernzielId, nurLernziel),
        inArray(versuch.id, [...hauptgespraech]),
        isNotNull(versuch.ergebnis),
        inArray(versuch.art, [...ARTEN_MIT_PUNKTEN]),
        or(eq(versuch.ergebnis, "falsch"), sql`${versuch.sicherheit} > 50`),
      ),
    );
  // Ticket 156: Ein Versuch ohne Session kommt aus dem Wiederholen und war nie im Hauptgespräch.
  const sessionIds = kandidaten.flatMap((k) => (k.sessionId === null ? [] : [k.sessionId]));
  if (sessionIds.length === 0) return [];
  const sichtbar = await tx
    .select({ id: session.id, name: session.name, themaId: thema.id, thema: thema.name })
    .from(session)
    .leftJoin(thema, eq(thema.id, session.themaId))
    .where(
      inArray(session.id, sessionIds),
    );
  // Ticket 198: Liegt die Session im Papierkorb und behielt die Person ihre Fehler, steht der Eintrag ohne Session da.
  // Das Thema nennt dann das Lernziel der Frage.
  const sessions: { id: string; name: string | null; themaId: string | null; thema: string | null }[] = sessionIds.map(
    (id) => sichtbar.find((s) => s.id === id) ?? { id, name: null, themaId: null, thema: null },
  );
  const ersteVersuche = new Map<string, { geuebt: number; behoben: boolean; lernzielId: string | null }>();
  const liste: MeinFehler[] = [];
  for (const s of sessions) {
    const versuche = await versucheIn(tx, s.id);
    const dokumente = await dokumenteLesen(tx, s.id);
    const ketten = new Map<string, Versuch[]>();
    for (const v of versuche) {
      if (!hauptgespraech.has(v.id) || !ARTEN_MIT_PUNKTEN.includes(v.art) || v.ergebnis === null) continue;
      const kette = v.ursprungId ?? v.id;
      ketten.set(kette, [...(ketten.get(kette) ?? []), v]);
    }
    const ids = [...ketten.keys()];
    if (ids.length > 0) {
      const zeilen = await tx
        .select({ id: versuch.id, geuebt: versuch.fehlerGeuebt, behoben: versuch.fehlerBehoben, lernzielId: versuch.lernzielId })
        .from(versuch)
        .where(inArray(versuch.id, ids));
      for (const z of zeilen) ersteVersuche.set(z.id, z);
    }
    for (const [kette, bewertet] of ketten) {
      const erster = versuche.find((v) => v.id === kette);
      if (!erster?.abgeschlossen) continue;
      const fehlvorstellungen = bewertet.filter(istFehlvorstellung);
      const falsche = bewertet.filter((v) => v.ergebnis === "falsch" || istFehlvorstellung(v));
      const zuletzt = falsche.at(-1);
      if (!zuletzt) continue;
      const falscherPunkt = zuletzt.punkte.find((p) => p.urteil === "falsch");
      const belegt = erster.punkte.find((p) => p.dokumentId !== null);
      const dokument = dokumente.find((d) => d.id === belegt?.dokumentId);
      const stand = ersteVersuche.get(kette);
      if (nurLernziel !== undefined && stand?.lernzielId !== nurLernziel) continue;
      const ohneSession = s.name === null ? await themaDesLernziels(tx, stand?.lernzielId ?? null) : null;
      liste.push({
        id: kette,
        art: fehlvorstellungen.length > 0 ? "fehlvorstellung" : "luecke",
        status: stand?.behoben ? "behoben" : "offen",
        frage: erster.frage,
        antwort: zuletzt.antwort,
        sicherheit: zuletzt.sicherheit,
        ursache: falscherPunkt?.ursache ?? null,
        punkte: erster.punkte.map((p) => p.wortlaut),
        fundstelle:
          belegt && dokument
            ? {
                dokument: { kurz: dokument.kurz, id: dokument.id, dateiname: dokument.dateiname, art: dokument.art },
                beleg: { dokument: dokument.kurz, seite: belegt.seite, zeitmarke: belegt.zeitmarke },
                aussage: belegt.wortlaut,
              }
            : null,
        themaId: ohneSession ? ohneSession.themaId : s.themaId,
        thema: ohneSession ? ohneSession.thema : s.thema,
        session: s.name,
        sessionId: s.name === null ? null : s.id,
        kurznummer: erster.lernziel,
        datum: await beantwortetAm(tx, zuletzt.id),
        versuche: bewertet.length + (stand?.geuebt ?? 0),
        kannUeben: stand?.lernzielId !== null && stand?.lernzielId !== undefined,
        alsKarte: false,
      });
    }
  }
  if (liste.length === 0) return liste;
  const karten = await tx
    .select({ id: karteikarte.fehlerVersuchId })
    .from(karteikarte)
    .where(inArray(karteikarte.fehlerVersuchId, liste.map((f) => f.id)));
  const alsKarte = new Set(karten.map((k) => k.id));
  return liste.map((f) => ({ ...f, alsKarte: alsKarte.has(f.id) })).sort((a, b) => b.datum.localeCompare(a.datum));
}

/**
 * Ticket 164: die Versuche, deren Antwort eine Nachricht im Hauptgespräch ihrer Session ist. Nur sie können Fehler sein.
 * Die Auswahl nimmt Antworten aus dem Hauptgespräch auf, statt andere Orte wie Zwischenfrage, Karteikarte oder
 * Seitenzweig einzeln auszuschliessen. So erzeugt auch ein künftiger Ort für Antworten keinen Fehler.
 */
async function antwortenImHauptgespraech(tx: AppDb, nurLernziel?: string): Promise<Set<string>> {
  const zumLernziel = nurLernziel === undefined ? undefined : eq(versuch.lernzielId, nurLernziel);
  const zeilen = await tx
    .select({ id: versuch.id })
    .from(versuch)
    .innerJoin(nachricht, and(eq(nachricht.id, versuch.antwortNachrichtId), eq(nachricht.sessionId, versuch.sessionId)))
    .where(zumLernziel);
  // Ticket 198: Das Gespräch einer Session im Papierkorb ist verborgen; ob die Antwort dort stand, hält der Versuch fest.
  const ohneGespraech = await tx
    .select({ id: versuch.id })
    .from(versuch)
    .where(and(eq(versuch.antwortImGespraech, true), zumLernziel));
  return new Set([...zeilen, ...ohneGespraech].map((z) => z.id));
}

/** Ticket 198: das Thema eines Lernziels, für einen Fehler, dessen Session im Papierkorb liegt. */
async function themaDesLernziels(tx: AppDb, lernzielId: string | null): Promise<{ themaId: string | null; thema: string | null }> {
  if (lernzielId === null) return { themaId: null, thema: null };
  const [z] = await tx
    .select({ themaId: thema.id, thema: thema.name })
    .from(lernziel)
    .innerJoin(thema, eq(thema.id, lernziel.themaId))
    .where(eq(lernziel.id, lernzielId));
  return z ?? { themaId: null, thema: null };
}

/**
 * Ticket 271: ob unter "Meine Fehler" ein offener Eintrag zu diesem Lernziel steht. Dann ist es nicht gefestigt. Liest nur
 * Versuche dieses Lernziels, darum auch ohne Zeilensicherheit nur Daten seiner Person.
 */
export async function offenerFehlerZu(tx: AppDb, lernzielId: string): Promise<boolean> {
  return (await fehlerLesen(tx, undefined, lernzielId)).some((f) => f.status === "offen");
}

/** Ticket 198: wie viele Einträge unter "Meine Fehler" aus dieser Session stammen, für die Warnung vor dem Löschen. */
export async function fehlerZahl(tx: AppDb, sessionId: string): Promise<number> {
  return (await fehlerLesen(tx, sessionId)).length;
}

async function beantwortetAm(tx: AppDb, id: string): Promise<string> {
  const [z] = await tx.select({ am: versuch.beantwortetAm, gestellt: versuch.gestelltAm }).from(versuch).where(eq(versuch.id, id));
  return (z?.am ?? z?.gestellt ?? new Date()).toISOString();
}

/** Die Karte, wie die Wiederholung sie braucht, mit Thema, Kurznummer, Stand und Priorität ihres Lernziels. */
async function wiederholKarte(tx: AppDb, id: string): Promise<WiederholKarte | null> {
  const [z] = await tx
    .select({ k: karteikarte, nr: lernziel.nr, stand: lernziel.stand, prioritaet: lernziel.prioritaet, t: thema })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    // Ticket 292: Ein Lernziel einer Session ohne Thema hat kein Thema.
    .leftJoin(thema, eq(thema.id, lernziel.themaId))
    .where(eq(karteikarte.id, id));
  if (!z) return null;
  return {
    id: z.k.id,
    lernzielId: z.k.lernzielId,
    themaId: z.t?.id ?? null,
    thema: z.t?.name ?? null,
    kurznummer: `L${String(z.nr)}`,
    frage: z.k.frage,
    antwort: z.k.antwort,
    stand: z.stand,
    prioritaet: z.prioritaet,
    unklar: z.k.unklar,
    gesperrt: z.k.gesperrt,
    booster: z.k.booster,
    faellig: z.k.faellig.toISOString(),
  };
}

/** Die Rückseite der Karte zu einem Fehler: die Bewertungspunkte nummeriert. */
async function rueckseite(tx: AppDb, id: string): Promise<string> {
  return (await punkteLesen(tx, id)).map((p) => `${String(p.nr)}. ${p.wortlaut}`).join("\n");
}

/**
 * Ticket 488: Der zweite Klick auf "Als Karteikarte speichern" legt die Karte in den Papierkorb. Hat die Person sie
 * seither wiederholt oder geändert, braucht es wie beim Lesezeichen (Ticket 154) `bestaetigt`.
 */
async function karteZuruecknehmen(tx: AppDb, id: string, bestaetigt: boolean): Promise<"nicht_gefunden" | "geaendert" | "entfernt"> {
  const [karte] = await tx.select().from(karteikarte).where(eq(karteikarte.fehlerVersuchId, id)).for("update");
  if (!karte) return "nicht_gefunden";
  if (!bestaetigt) {
    const [v] = await tx.select({ frage: versuch.frage }).from(versuch).where(eq(versuch.id, id));
    if (karte.fsrs.reps > 0 || karte.frage !== v?.frage || karte.antwort !== (await rueckseite(tx, id))) return "geaendert";
  }
  await inPapierkorbLegen(tx, "karteikarte", karte.id);
  return "entfernt";
}

/**
 * Ticket 33: "Nochmal üben" wie im Mockup, seit Ticket 488 auch "Als Karteikarte speichern". Gibt die Karte zum Fehler zurück und legt sie beim ersten Klick an: die Frage
 * wörtlich, die Bewertungspunkte als Antwort, gesperrt, damit die Wiederholung genau diese Frage stellt. null: Den
 * Fehler gibt es nicht, "ohne_lernziel": Eine Karte braucht ein Lernziel.
 */
async function karteZumFehler(tx: AppDb, personId: string, id: string): Promise<WiederholKarte | null | "ohne_lernziel"> {
  const [erster] = await tx
    .select()
    .from(versuch)
    .where(and(eq(versuch.id, id), sql`${versuch.ursprungId} IS NULL`, inArray(versuch.art, [...ARTEN_MIT_PUNKTEN])));
  if (!erster?.ergebnis) return null;
  await ausPapierkorbHolen(tx, "karteikarte", eq(karteikarte.fehlerVersuchId, id));
  const [vorhanden] = await tx.select({ id: karteikarte.id }).from(karteikarte).where(eq(karteikarte.fehlerVersuchId, id));
  if (vorhanden) return wiederholKarte(tx, vorhanden.id);
  if (!erster.lernzielId) return "ohne_lernziel";
  const { faellig, fsrs } = neueKarte(new Date());
  const [neu] = await tx
    .insert(karteikarte)
    .values({
      personId,
      lernzielId: erster.lernzielId,
      frage: erster.frage,
      antwort: await rueckseite(tx, id),
      gesperrt: true,
      faellig,
      fsrs,
      fehlerVersuchId: id,
    })
    .returning({ id: karteikarte.id });
  return neu ? wiederholKarte(tx, neu.id) : null;
}

/**
 * Ticket 33: Die Person hat eine Karte aus "Meine Fehler" selbst bewertet. Richtig (gut, leicht) behebt den Fehler,
 * falsch (nochmal) öffnet ihn wieder, wie im Mockup. Beides zählt als Versuch. Teilweise (schwer) ändert nichts.
 */
export async function fehlerGeuebt(tx: AppDb, fehlerVersuchId: string | null, ergebnis: Ergebnis): Promise<void> {
  if (!fehlerVersuchId || ergebnis === "teilweise") return;
  await tx
    .update(versuch)
    .set({ fehlerGeuebt: sql`${versuch.fehlerGeuebt} + 1`, fehlerBehoben: ergebnis === "richtig" })
    .where(eq(versuch.id, fehlerVersuchId));
  // Ticket 271: Die Karteikarte selbst ist kein Beleg; die Folge für "gefestigt" führt die Selbstbewertung nach.
}

/** Wege zu "Meine Fehler". */
export function fehlerRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  routen.get("/fehler", async (c) => c.json<MeinFehler[]>(await alsPerson(db, c.var.personId, fehlerLesen)));

  routen.post("/fehler/:id/karte", async (c) => {
    const id = idPflicht(c);
    const karte = await alsPerson(db, c.var.personId, (tx) => karteZumFehler(tx, c.var.personId, id));
    if (karte === "ohne_lernziel") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 409);
    if (!karte) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<WiederholKarte>(karte);
  });

  routen.delete("/fehler/:id/karte", async (c) => {
    const id = idPflicht(c);
    const ergebnis = await alsPerson(db, c.var.personId, (tx) => karteZuruecknehmen(tx, id, c.req.query("bestaetigt") === "1"));
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "geaendert") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.body(null, 204);
  });

  return routen;
}
