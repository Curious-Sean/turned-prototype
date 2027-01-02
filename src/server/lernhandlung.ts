import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { lernhandlung, nachricht } from "./db/schema";
import type { Einordnung } from "./entscheider";
import { sichtbar, vermutungenLesen } from "../shared/antwort";
import { sicherheitSchema, type Grobfrage, type Grobgruppe, type Lernhandlung, type LernhandlungArt, type Sicherheit, type Zitat } from "../shared/schemas";

// Einordnung jeder Eingabe in einer Session, Ticket 19. Siehe 02-datenmodell.md, Tabelle lernhandlung, und
// 03-lernablauf.md, "Lernhandlung" und "Abweichung". Die Lernhandlung verlässt diese Datei nur in `lernhandlungenLesen`,
// für die Auswertung. Gespräch und Turny bekommen sie nie.

/** Eingaben, auf die Turny eigens im Gespräch antwortet, ohne Bewertung. Die offene Frage bleibt stehen. */
export type NebenDerFrage = "visualisierung" | "frage_unklar" | "sonstiges";

/**
 * Wohin der Code eine Eingabe nach der Einordnung leitet, 03-lernablauf.md, Tabelle "Weiterleitung". Nur eine Antwort
 * wird bewertet. Bei einer Abweichung zeigt der Code die Grobfrage, bei der Pause sagt er selbst etwas, beides ohne das
 * Lehrmodell. Eine Nebenfrage öffnet das Feld der Nebenfrage, eine Visualisierung ohne genannte Art die Auswahl
 * "Visualisieren als …", ein Wunsch zum Plan ändert ihn sofort (Ticket 554). Nach der Wahl in der
 * Grobfrage stellt Turny die Feinfrage (Ticket 110). Zur Bitte um ein Bild sucht Turny sofort eines, ohne Fenster und
 * ohne Bestätigung (Ticket 769, entschieden am 01.01.2027 vom Gründer). Auf alles andere antwortet Turny eigens.
 */
export function wegDerEingabe(
  e: Einordnung,
): "antwort" | "grobfrage" | "pause" | "nebenfrage_feld" | "auswahl" | "websuche_fenster" | "planwunsch" | "bildfrage" | NebenDerFrage {
  switch (e.weiterleitung) {
    case "antwort":
    case "pause":
    case "bildfrage":
    case "frage_unklar":
    case "sonstiges":
      return e.weiterleitung;
    case "nebenfrage":
      return "nebenfrage_feld";
    case "visualisierung":
      return e.diagrammArt === null ? "auswahl" : "visualisierung";
    case "websuche":
      // Ticket 303: Turny sucht nie selbst, die Oberfläche öffnet den Reiter "Aus dem Web".
      return "websuche_fenster";
    case "plan":
      return "planwunsch";
    case "abweichung":
      return "grobfrage";
  }
}

/**
 * Hält die Einordnung einer Eingabe fest, so wie der Entscheider sie traf. Ob eine Antwort begründet ist, entscheidet
 * der Entscheider, nicht der Code (03-lernablauf.md, "Lernhandlung", Ticket 111).
 */
export async function einordnungFesthalten(
  tx: AppDb,
  e: { personId: string; sessionId: string; nachrichtId: string; versuchId: string | null; einordnung: Einordnung },
): Promise<void> {
  await tx.insert(lernhandlung).values({
    personId: e.personId,
    sessionId: e.sessionId,
    nachrichtId: e.nachrichtId,
    versuchId: e.versuchId,
    weiterleitung: e.einordnung.weiterleitung,
    // Seit Ticket 121 ist jede Abweichung motivational.
    abweichung: e.einordnung.weiterleitung === "abweichung" ? "motivational" : "keine",
    lernhandlung: e.einordnung.lernhandlung,
    art: e.einordnung.art,
    eingeordnetVon: "entscheider",
    konfidenz: e.einordnung.konfidenz,
  });
}

/**
 * Ticket 557: Fehlt neben der Antwort oder dem Planwunsch die Motivation, steht die Eingabe noch einmal im Nebenkontext,
 * und die Grobfrage hängt an ihr. So bleibt die Antwort im Lerngespräch. Gibt die ID der Nachricht zurück.
 */
export async function motivationNachtragen(
  tx: AppDb,
  e: { personId: string; sessionId: string; text: string; einordnung: Einordnung },
): Promise<string> {
  const { personId, sessionId, text } = e;
  const [n] = await tx.insert(nachricht).values({ personId, sessionId, schrittId: null, rolle: "person", text, art: null, neben: "abweichung" }).returning({ id: nachricht.id });
  if (!n) throw new Error("Nachricht nicht gespeichert");
  await einordnungFesthalten(tx, { personId, sessionId, nachrichtId: n.id, versuchId: null, einordnung: { ...e.einordnung, weiterleitung: "abweichung" } });
  return n.id;
}

/** Die Grobfragen einer Session, in der Reihenfolge der Nachrichten. */
export async function grobfragenIn(tx: AppDb, sessionId: string): Promise<Grobfrage[]> {
  const zeilen = await tx
    .select({
      nachrichtId: lernhandlung.nachrichtId,
      gewaehlt: lernhandlung.grobfrage,
      feinfrage: lernhandlung.feinfrage,
      stand: lernhandlung.abweichungStand,
    })
    .from(lernhandlung)
    .innerJoin(nachricht, eq(nachricht.id, lernhandlung.nachrichtId))
    .where(and(eq(lernhandlung.sessionId, sessionId), eq(lernhandlung.weiterleitung, "abweichung"), eq(lernhandlung.abweichung, "motivational")))
    .orderBy(asc(nachricht.nr));
  // Ticket 297: Eine mit dem Kreuz geschlossene Grobfrage verschwindet.
  return zeilen.filter((z) => z.stand !== "verworfen" && z.stand !== "antwort").map((z) => ({
    nachrichtId: z.nachrichtId,
    gewaehlt: z.gewaehlt?.[0] ?? null,
    feinfrage:
      z.stand === "feinfrage" && z.feinfrage !== null ? { text: sichtbar(z.feinfrage).trim(), vermutungen: vermutungenLesen(z.feinfrage) } : null,
    laeuft: z.stand === "gespraech",
  }));
}

/**
 * Hält die Gruppe fest, die die Person in der Grobfrage wählt (Ticket 110). Danach stellt Turny die Feinfrage.
 * "nicht_gefunden": keine Grobfrage dieser Session zu dieser Nachricht. "schon_beantwortet": schon gewählt. Eine neue
 * Wahl geht erst nach `grobfrageZurueck`.
 */
export async function gruppeWaehlen(
  tx: AppDb,
  sessionId: string,
  nachrichtId: string,
  gruppe: Grobgruppe,
): Promise<"ok" | "nicht_gefunden" | "schon_beantwortet"> {
  const frage = (await grobfragenIn(tx, sessionId)).find((g) => g.nachrichtId === nachrichtId);
  if (!frage) return "nicht_gefunden";
  if (frage.gewaehlt !== null) return "schon_beantwortet";
  await tx.update(lernhandlung).set({ grobfrage: [gruppe] }).where(eq(lernhandlung.nachrichtId, nachrichtId));
  return "ok";
}

/** Turnys Feinfrage zur gewählten Gruppe, im Wortlaut mit den Vermutungen in ihren Tags. Ab jetzt wartet sie auf Antwort. */
export async function feinfrageFesthalten(tx: AppDb, nachrichtId: string, feinfrage: string): Promise<void> {
  await tx.update(lernhandlung).set({ feinfrage, abweichungStand: "feinfrage" }).where(eq(lernhandlung.nachrichtId, nachrichtId));
}

/**
 * "Zurück" in der Feinfrage, und der Weg zurück, wenn Turny keine Feinfrage zustande bringt: Die Grobfrage ist wieder
 * offen. Nur solange die Person die Feinfrage nicht beantwortet hat, sonst "bereits_erledigt".
 */
export async function grobfrageZurueck(tx: AppDb, sessionId: string, nachrichtId: string): Promise<"ok" | "nicht_gefunden" | "bereits_erledigt"> {
  const [zeile] = await tx
    .select({ stand: lernhandlung.abweichungStand })
    .from(lernhandlung)
    .where(and(eq(lernhandlung.sessionId, sessionId), eq(lernhandlung.nachrichtId, nachrichtId), eq(lernhandlung.abweichung, "motivational")));
  if (!zeile) return "nicht_gefunden";
  if (zeile.stand !== null && zeile.stand !== "feinfrage") return "bereits_erledigt";
  await tx.update(lernhandlung).set({ grobfrage: null, feinfrage: null, abweichungStand: null }).where(eq(lernhandlung.nachrichtId, nachrichtId));
  return "ok";
}

/** Die Eingabe hinter einer verworfenen Grobfrage, so wie die Person sie schickte (Ticket 297). */
export interface VerworfeneEingabe {
  text: string;
  sicherheit: Sicherheit | null;
  skizzeId: string | null;
  weitereSkizzen: string[];
  zitate: Zitat[];
}

/**
 * Ticket 297: Das Kreuz an der Grobfrage verwirft sie. Nur eine wartende Grobfrage hinter der letzten eigenen Nachricht
 * im Lerngespräch, sonst "bereits_erledigt". Die Einordnung des Entscheiders bleibt stehen, nur ihr Stand ändert sich.
 * Zurück kommt die auslösende Eingabe, damit sie als Antwort auf die offene Frage gilt.
 */
export async function grobfrageVerwerfen(
  tx: AppDb,
  sessionId: string,
  nachrichtId: string,
): Promise<VerworfeneEingabe | "nur_verworfen" | "nicht_gefunden" | "bereits_erledigt"> {
  const frage = (await grobfragenIn(tx, sessionId)).find((g) => g.nachrichtId === nachrichtId);
  if (!frage) {
    const [zeile] = await tx.select({ id: lernhandlung.nachrichtId }).from(lernhandlung).where(and(eq(lernhandlung.sessionId, sessionId), eq(lernhandlung.nachrichtId, nachrichtId)));
    return zeile ? "bereits_erledigt" : "nicht_gefunden";
  }
  if (frage.gewaehlt !== null || frage.feinfrage !== null || frage.laeuft) return "bereits_erledigt";
  const verwerfen = () => tx.update(lernhandlung).set({ abweichungStand: "verworfen" }).where(eq(lernhandlung.nachrichtId, nachrichtId));
  // Ticket 557: Diese Grobfrage folgte auf eine Antwort, die schon bewertet ist, oder auf einen Wunsch zum Plan.
  const [eigene] = await tx.select({ neben: nachricht.neben }).from(nachricht).where(eq(nachricht.id, nachrichtId));
  if (eigene?.neben === "abweichung") {
    await verwerfen();
    return "nur_verworfen";
  }
  const [letzte] = await tx
    .select({ id: nachricht.id, text: nachricht.text, sicherheit: nachricht.sicherheit, skizzeId: nachricht.skizzeId, weitereSkizzen: nachricht.weitereSkizzen, zitate: nachricht.zitate })
    .from(nachricht)
    .where(and(eq(nachricht.sessionId, sessionId), eq(nachricht.rolle, "person"), isNull(nachricht.neben)))
    .orderBy(desc(nachricht.nr))
    .limit(1);
  if (letzte?.id !== nachrichtId) return "bereits_erledigt";
  await verwerfen();
  return { text: letzte.text, sicherheit: sicherheitSchema.nullable().catch(null).parse(letzte.sicherheit), skizzeId: letzte.skizzeId, weitereSkizzen: letzte.weitereSkizzen, zitate: letzte.zitate };
}

/**
 * Ticket 297: Die Eingabe hinter der geschlossenen Grobfrage gilt als Antwort. Die Nachricht selbst bleibt unverändert,
 * weil das Gespräch ein Protokoll ist (drizzle/0004_nachricht.sql); ihre Art leitet `eintraegeLesen` aus diesem Stand ab.
 */
export async function verworfeneAlsAntwort(tx: AppDb, nachrichtId: string): Promise<void> {
  await tx.update(lernhandlung).set({ abweichungStand: "antwort" }).where(eq(lernhandlung.nachrichtId, nachrichtId));
}

/** Eine Abweichung, deren Feinfrage wartet oder deren Gespräch läuft. */
export interface LaufendeAbweichung {
  nachrichtId: string;
  gruppe: Grobgruppe;
  stand: "feinfrage" | "gespraech";
  /** Turnys Feinfrage im Wortlaut. */
  feinfrage: string;
}

/** Die laufende Abweichung der Session, die jüngste. null: keine, die offene Frage ist dran. */
export async function laufendeAbweichung(tx: AppDb, sessionId: string): Promise<LaufendeAbweichung | null> {
  const [z] = await tx
    .select({
      nachrichtId: lernhandlung.nachrichtId,
      gewaehlt: lernhandlung.grobfrage,
      feinfrage: lernhandlung.feinfrage,
      stand: lernhandlung.abweichungStand,
    })
    .from(lernhandlung)
    .innerJoin(nachricht, eq(nachricht.id, lernhandlung.nachrichtId))
    .where(and(eq(lernhandlung.sessionId, sessionId), inArray(lernhandlung.abweichungStand, ["feinfrage", "gespraech"])))
    .orderBy(desc(nachricht.nr))
    .limit(1);
  const gruppe = z?.gewaehlt?.[0];
  if (!z || !gruppe || (z.stand !== "feinfrage" && z.stand !== "gespraech")) return null;
  return { nachrichtId: z.nachrichtId, gruppe, stand: z.stand, feinfrage: z.feinfrage ?? "" };
}

/** Die Person hat die Feinfrage beantwortet: Das Gespräch zur Abweichung läuft. */
export async function abweichungImGespraech(tx: AppDb, nachrichtId: string): Promise<void> {
  await tx.update(lernhandlung).set({ abweichungStand: "gespraech" }).where(eq(lernhandlung.nachrichtId, nachrichtId));
}

/**
 * Beendet jede laufende Abweichung der Session: Turny ist zur offenen Frage zurückgekehrt oder hat sie ersetzt, oder die
 * Person geht anders weiter, etwa in den Planmodus oder mit "Überspringen".
 */
export async function abweichungBeenden(tx: AppDb, sessionId: string): Promise<void> {
  await tx
    .update(lernhandlung)
    .set({ abweichungStand: "beendet" })
    .where(and(eq(lernhandlung.sessionId, sessionId), inArray(lernhandlung.abweichungStand, ["feinfrage", "gespraech"])));
}

/** Eine gespeicherte Lernhandlung, für die Auswertung zu Leitfrage 1. */
export interface GespeicherteLernhandlung {
  nachrichtId: string;
  versuchId: string | null;
  lernhandlung: Lernhandlung;
  art: LernhandlungArt;
  eingeordnetVon: "code" | "entscheider";
  konfidenz: number | null;
}

/** Die Lernhandlungen einer Session, älteste zuerst. */
export async function lernhandlungenLesen(db: Datenbank, personId: string, sessionId: string): Promise<GespeicherteLernhandlung[]> {
  return alsPerson(db, personId, (tx) =>
    tx
      .select({
        nachrichtId: lernhandlung.nachrichtId,
        versuchId: lernhandlung.versuchId,
        lernhandlung: lernhandlung.lernhandlung,
        art: lernhandlung.art,
        eingeordnetVon: lernhandlung.eingeordnetVon,
        konfidenz: lernhandlung.konfidenz,
      })
      .from(lernhandlung)
      .innerJoin(nachricht, eq(nachricht.id, lernhandlung.nachrichtId))
      .where(eq(lernhandlung.sessionId, sessionId))
      .orderBy(asc(nachricht.nr)),
  );
}
