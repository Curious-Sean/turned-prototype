// Die Zwischenfrage, Ticket 26. Siehe 03-lernablauf.md, "Zwischenfrage": Wartet die Person auf Turny, bietet der Code
// eine Frage aus der Datenbank an, ohne Modell. Ihre Antwort bewertet die Person selbst im Seitenzweig, ohne Modell
// (Ticket 156). Das Hauptgespräch sieht davon nichts.
import { Hono } from "hono";
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { befinden, bewertungspunkt, karteikarte, lernziel, person, schritt, session, versuch } from "./db/schema";
import { STUFE_NACH_ERGEBNIS, wiederholt } from "./fsrs";
import { ergebnisAusCheckliste, selbstbewertungFolgen } from "./bewertung";
import { ARTEN_IM_SEITENZWEIG, punkteLesen, selbstbewertungFesthalten } from "./versuch";
import { abfrageAlsZwischenfrage } from "./abfrage";
import type { Vorschreiber } from "./schritt";
import { idAusPfad, type Angemeldet } from "./http";
import {
  befindenEingabeSchema,
  sicherheitSchema,
  type Fehler,
  type Ergebnis,
  type Sicherheit,
  type Urteil,
  type Zwischenfrage,
  type ZwischenfrageAntwort,
  type ZwischenfrageErgebnis,
  zwischenfrageAntwortEingabeSchema,
  zwischenfrageBewertungEingabeSchema,
} from "../shared/schemas";

/** Die Session der Person mit ihrem Thema. null: Es gibt sie nicht, oder sie gehört jemand anderem. */
async function sessionLesen(tx: AppDb, sessionId: string) {
  const [s] = await tx.select({ id: session.id, themaId: session.themaId }).from(session).where(eq(session.id, sessionId));
  return s ?? null;
}

/**
 * Die fällige Karteikarte, die zuerst dran ist: Booster vor den anderen, dann die am längsten fällige. `themaId`: nur aus
 * diesem Thema. null: aus allen Themen der Person, Ticket 154.
 */
async function faelligeKarte(tx: AppDb, themaId: string | null) {
  const [k] = await tx
    .select({ id: karteikarte.id, frage: karteikarte.frage, antwort: karteikarte.antwort, lernzielId: karteikarte.lernzielId })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .where(and(themaId === null ? undefined : eq(lernziel.themaId, themaId), lte(karteikarte.faellig, new Date())))
    .orderBy(desc(karteikarte.booster), asc(karteikarte.faellig))
    .limit(1);
  return k ?? null;
}

/**
 * Die letzte Antwort auf die Energiefrage in der Session als Hintergrundzeile für <messwerte> (01-architektur.md). null:
 * Die Person hat sie in dieser Session nicht beantwortet.
 */
export async function befindenText(tx: AppDb, sessionId: string): Promise<string | null> {
  const zeilen = await tx
    .select({ energie: befinden.energie, zeit: befinden.zeit })
    .from(befinden)
    .where(eq(befinden.sessionId, sessionId))
    .orderBy(desc(befinden.zeitpunkt));
  const energie = zeilen.find((z) => z.energie !== null)?.energie;
  const zeit = zeilen.find((z) => z.zeit !== null)?.zeit;
  const teile = [
    ...(energie == null ? [] : [`Energie ${String(energie)} von 5`]),
    ...(zeit == null ? [] : [`Zeit ${String(zeit)} Minuten`]),
  ];
  return teile.length === 0 ? null : `Befinden: ${teile.join(", ")}`;
}

/**
 * Wählt die Zwischenfrage, bei jeder Wartezeit in derselben Reihenfolge (Ticket 154): zuerst die Energiefrage, bis die
 * Person sie in dieser Session beantwortet hat. Dann eine Abfrage, die Turny schon vorausgeschrieben hat (Ticket 86),
 * dann eine fällige Karteikarte aus dem Thema der Session, mit "Karteikarten aus allen Themen" aus allen. Eine früher
 * falsch beantwortete Frage kommt nicht, zu kompliziert (03-lernablauf.md, Ticket 140). null: nichts anzubieten.
 */
async function zwischenfrageWaehlen(tx: AppDb, personId: string, s: { id: string; themaId: string | null }): Promise<Zwischenfrage | null> {
  const [beantwortet] = await tx
    .select({ id: befinden.id })
    .from(befinden)
    .where(and(eq(befinden.sessionId, s.id), isNotNull(befinden.energie)))
    .limit(1);
  if (!beantwortet) return { art: "energie" };
  const abfrage = await abfrageAlsZwischenfrage(tx, personId, s.id);
  if (abfrage) {
    const [karte] = await tx.select({ id: karteikarte.id }).from(karteikarte).where(eq(karteikarte.abfrageVersuchId, abfrage.id));
    return { art: "abfrage", versuchId: abfrage.id, frage: abfrage.frage, lesezeichen: karte !== undefined };
  }
  const [p] = await tx.select({ alle: person.karteikartenAlleThemen }).from(person).where(eq(person.id, personId));
  const karte = p?.alle ? await faelligeKarte(tx, null) : s.themaId === null ? null : await faelligeKarte(tx, s.themaId);
  if (karte) return { art: "karteikarte", karteId: karte.id, frage: karte.frage };
  return null;
}

/** Der Schritt, in dem der Seitenzweig liegt: der laufende, sonst der letzte der Session. */
async function schrittDerSession(tx: AppDb, sessionId: string) {
  const [s] = await tx
    .select({ id: schritt.id })
    .from(schritt)
    .where(eq(schritt.sessionId, sessionId))
    .orderBy(sql`${schritt.status} = 'laeuft' desc`, desc(schritt.nr))
    .limit(1);
  return s ?? null;
}

/**
 * Ticket 86 und 156: Die Antwort auf eine Abfrage als Zwischenfrage füllt den vorausgeschriebenen Versuch, mit der
 * Sicherheit. Die Frage gilt damit als jetzt gestellt. Einen weiteren Anlauf gibt es nicht. null: Den Versuch gibt es in
 * der Session nicht. "beantwortet": Die Person hat ihn schon beantwortet.
 */
async function abfrageBeantworten(tx: AppDb, sessionId: string, versuchId: string, antwort: string, sicherheit: Sicherheit | null) {
  const [v] = await tx
    .select()
    .from(versuch)
    .where(and(eq(versuch.id, versuchId), eq(versuch.sessionId, sessionId), eq(versuch.art, "zwischenfrage")));
  if (!v) return null;
  if (v.beantwortetAm !== null) return "beantwortet" as const;
  const jetzt = new Date();
  await tx.update(versuch).set({ antwort, sicherheit, gestelltAm: jetzt, beantwortetAm: jetzt }).where(eq(versuch.id, v.id));
  return { versuchId: v.id, punkte: (await punkteLesen(tx, v.id)).map((p) => p.wortlaut) };
}

/**
 * Legt den Versuch zu einer fälligen Karteikarte im Seitenzweig an, schon beantwortet, mit der Sicherheit. Ihre Rückseite
 * ist der einzige Bewertungspunkt. null: Die Karte oder einen Schritt der Session gibt es nicht.
 */
async function karteBeantworten(tx: AppDb, personId: string, sessionId: string, karteId: string, antwort: string, sicherheit: Sicherheit | null) {
  const [k] = await tx.select().from(karteikarte).where(eq(karteikarte.id, karteId));
  const ort = await schrittDerSession(tx, sessionId);
  if (!k || !ort) return null;
  const jetzt = new Date();
  const [v] = await tx
    .insert(versuch)
    .values({
      personId,
      sessionId,
      schrittId: ort.id,
      art: "karteikarte",
      frage: k.frage,
      lernzielId: k.lernzielId,
      karteikarteId: k.id,
      gestelltAm: jetzt,
      antwort,
      sicherheit,
      beantwortetAm: jetzt,
    })
    .returning({ id: versuch.id });
  if (!v) throw new Error("Versuch im Seitenzweig nicht gespeichert");
  await tx.insert(bewertungspunkt).values({ personId, versuchId: v.id, nr: 1, wortlaut: k.antwort, pruefergebnis: "unbelegt" });
  return { versuchId: v.id, punkte: [k.antwort] };
}

export function zwischenfrageRouten({
  db,
  vorschreiber = null,
}: {
  db: Datenbank;
  /** Ticket 86: schreibt nach einer Antwort die nächste fällige Abfrage voraus. null: nie. */
  vorschreiber?: Vorschreiber | null;
}) {
  const routen = new Hono<Angemeldet>();

  routen.get("/sessions/:id/zwischenfrage", async (c) => {
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const gewaehlt = await alsPerson(db, c.var.personId, async (tx) => {
      const s = await sessionLesen(tx, sessionId);
      return s ? { frage: await zwischenfrageWaehlen(tx, c.var.personId, s) } : null;
    });
    if (!gewaehlt) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (!gewaehlt.frage) return c.body(null, 204);
    return c.json<Zwischenfrage>(gewaehlt.frage);
  });

  // Die Antwort auf die Energiefrage. Turny sieht sie im nächsten Turn in <messwerte>.
  routen.post("/sessions/:id/befinden", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = befindenEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const gespeichert = await alsPerson(db, personId, async (tx) => {
      if (!(await sessionLesen(tx, sessionId))) return false;
      await tx.insert(befinden).values({ personId, sessionId, energie: eingabe.data.energie ?? null, zeit: eingabe.data.zeit ?? null });
      return true;
    });
    if (!gespeichert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.body(null, 204);
  });

  // Ticket 156: Die Antwort im Seitenzweig hält der Code mit der Sicherheit fest, ohne Modell. Die Person sieht danach die
  // Bewertungspunkte oder die Rückseite und bewertet sich selbst.
  routen.post("/sessions/:id/zwischenfrage/antwort", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = zwischenfrageAntwortEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { text, sicherheit } = eingabe.data;
    const neu = await alsPerson(db, personId, async (tx) => {
      if (!(await sessionLesen(tx, sessionId))) return null;
      if ("versuchId" in eingabe.data) return abfrageBeantworten(tx, sessionId, eingabe.data.versuchId, text, sicherheit);
      return karteBeantworten(tx, personId, sessionId, eingabe.data.karteId, text, sicherheit);
    });
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (neu === "beantwortet") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    return c.json<ZwischenfrageAntwort>(neu);
  });

  // Ticket 156: Die Selbstbewertung setzt Stand und XP wie eine Bewertung durch Turny, bei einer Karteikarte auch die
  // nächste Fälligkeit nach FSRS. Jeder Versuch wird einmal bewertet.
  routen.post("/sessions/:id/zwischenfrage/bewertung", async (c) => {
    const { personId } = c.var;
    const sessionId = idAusPfad(c);
    if (!sessionId) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = zwischenfrageBewertungEingabeSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const e = eingabe.data;
    const bewertet = await alsPerson(db, personId, async (tx) => {
      const [v] = await tx
        .select()
        .from(versuch)
        .where(and(eq(versuch.id, e.versuchId), eq(versuch.sessionId, sessionId), inArray(versuch.art, [...ARTEN_IM_SEITENZWEIG])));
      if (!v || v.beantwortetAm === null) return "nicht_gefunden" as const;
      if (v.ergebnis !== null) return "bewertet" as const;
      const sicherheit = sicherheitSchema.nullable().catch(null).parse(v.sicherheit);
      let urteile: Urteil[] = [];
      let ergebnis: Ergebnis;
      if ("abgehakt" in e) {
        if (v.art !== "zwischenfrage") return "ungueltig" as const;
        urteile = (await punkteLesen(tx, v.id)).map((p) => (e.abgehakt.includes(p.nr) ? "vorhanden" : "fehlt"));
        ergebnis = ergebnisAusCheckliste(urteile);
      } else {
        if (v.art !== "karteikarte") return "ungueltig" as const;
        ergebnis = e.ergebnis;
      }
      const folgen = selbstbewertungFolgen(ergebnis, sicherheit, v.art);
      // Ticket 180: Im freien Lernen ändert der Versuch den Stand keines Lernziels und bringt keine XP. Die Karteikarte
      // bekommt ihren nächsten Termin wie sonst.
      const [s] = await tx.select({ planAn: session.planAn }).from(session).where(eq(session.id, sessionId));
      const frei = s?.planAn === false;
      await selbstbewertungFesthalten(
        tx,
        { id: v.id, lernzielId: frei ? null : v.lernzielId, sicherheit },
        frei ? { ...folgen, xp: 0 } : folgen,
        urteile,
      );
      if (v.karteikarteId !== null) {
        const [bisher] = await tx.select().from(karteikarte).where(eq(karteikarte.id, v.karteikarteId)).for("update");
        if (bisher) {
          await tx
            .update(karteikarte)
            .set(wiederholt(bisher, STUFE_NACH_ERGEBNIS[ergebnis], new Date()))
            .where(eq(karteikarte.id, bisher.id));
        }
      }
      return { ergebnis, wackelig: folgen.wackelig };
    });
    if (bewertet === "nicht_gefunden") return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (bewertet === "bewertet") return c.json<Fehler>({ code: "bereits_erledigt" }, 409);
    if (bewertet === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    // Ticket 86: Nach der Antwort kann die nächste Abfrage dran sein.
    vorschreiber?.anstossen(personId, sessionId);
    return c.json<ZwischenfrageErgebnis>(bewertet);
  });

  return routen;
}
