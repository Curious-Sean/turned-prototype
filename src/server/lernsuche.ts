import { Hono } from "hono";
import { desc, eq, isNotNull, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Fehler, Lernsuche, Lerntreffer, Stand } from "../shared/schemas";
import { angepassteMinuten, minutenBisAllesSitzt } from "../web/themenstand";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { aktivitaet, karteikarte, lernziel, person, schritt, session, sessionLernziel, thema } from "./db/schema";
import type { Kostenlimit } from "./gateway/kostenlimit";
import type { Angemeldet } from "./http";
import type { Jev } from "./jev";
import { anfrageZerlegen, genauMuster, passung } from "../shared/freitext";

// Ticket 258: Die Person schreibt auf der Übersicht, was sie als Nächstes lernen will. Jev ordnet ihre Sessions und
// Kartendecks danach, wie gut sie dazu passen (entschieden am 20.12.2026 vom Gründer). Jev bewertet alle Sessions
// direkt, ohne Vorauswahl: Eine Vorauswahl nach Stichwort liesse bei "Herzschwäche" die Session "Herzinsuffizienz"
// herausfallen. Fällt Jev aus oder ist das Kostenlimit erreicht, ordnet die Stichwortsuche.

/** So viele Treffer zeigt die Übersicht höchstens (entschieden am 20.12.2026 vom Gründer). */
export const LERNSUCHE_HOECHSTENS = 5;
/**
 * Ab dieser Wahrscheinlichkeit gilt eine Session als passend. Startwert ohne Messung: Jevs Ja-Nein-Antwort liegt
 * zwischen 0 und 1, die Mitte trennt "eher ja" von "eher nein". An echten Eingaben einzustellen wie `JEV_SCHWELLE`.
 */
export const LERNSUCHE_SCHWELLE = 0.5;
/**
 * Eine Anfrage an Jev fasst 64 000 Tokens (docs.typesafe.ai, `models`, gelesen am 20.12.2026). Der Code rechnet
 * vorsichtig mit 3 Zeichen pro Token und lässt ein Viertel frei.
 */
const ZEICHEN_JE_ANFRAGE = 144_000;
/** Die Lernziele einer Session gehen nur bis zu dieser Länge an Jev, damit eine Session eine Anfrage nicht füllt. */
const ZEICHEN_LERNZIELE = 600;

/**
 * Eine Session der Person mit dem, was Jev von ihr sieht: Name, Thema, Wortlaut der Lernziele und den Lernstand, den
 * `lernstandSaetze` in Worte fasst (Ticket 429).
 */
export interface Kandidat {
  id: string;
  name: string;
  thema: string | null;
  lernziele: string[];
  status: Lerntreffer["status"];
  karten: number;
  /** Wann die Person zuletzt in der Session lernte oder eine ihrer Karten bewertete, sonst wann sie die Session anlegte. Millisekunden. */
  zuletztGelernt: number;
  /** Der Stand jedes Lernziels der Session. Jev bekommt nur die Deutung aller zusammen. */
  staende: Stand[];
  /** Die Lernzielgruppen des Plans, gezählt wie auf "Weitermachen": erledigt heisst Status "erledigt". */
  gruppen: { erledigt: number; alle: number };
  /** Wie `zuletztGelernt`, aber ohne das Anlegen: null, solange die Person in der Session nie lernte. */
  gelerntAm: number | null;
  /** Der Lernzeit-Faktor des Themas der Session (Ticket 341), null ohne Thema oder ohne Anpassung. */
  faktor: number | null;
  /** Ticket 442: Der Zeitfaktor des Kontos (`person.zeitfaktor`, Ticket 431). Jev bekommt die Minuten damit gerechnet. */
  kontoFaktor: number;
}

/** Ohne Hilfe gezeigt. "Selbst abgehakt" zählt mit: Die Person sagt, sie kann es. */
const OHNE_HILFE: Stand[] = ["retained", "unaided", "unaided_now", "selbst"];
const TAG_MS = 24 * 60 * 60 * 1000;

/**
 * Ticket 429, Schwellen der Deutung. KI-Entscheid, vom Gründer nicht einzeln bestätigt. "Gut kann" heisst ohne Hilfe
 * gezeigt; "das meiste" ab diesem Anteil der Lernziele, "einiges" ab `ANTEIL_EINIGES`, darunter "wenig".
 */
const ANTEIL_MEISTE = 0.6;
const ANTEIL_EINIGES = 0.3;
/** Bis so viele Minuten bis alles sitzt heisst die Session "kurz", ab `MINUTEN_LANG` "lang". */
const MINUTEN_KURZ = 20;
const MINUTEN_LANG = 60;
/** Ab so vielen Tagen seit dem letzten Lernen heisst es "lange nicht", bis `TAGE_KUERZLICH` "kürzlich". */
const TAGE_LANGE = 14;
const TAGE_KUERZLICH = 2;

function tageText(tage: number): string {
  return tage <= 0 ? "heute" : tage === 1 ? "gestern" : `vor ${String(tage)} Tagen`;
}

/**
 * Ticket 429, entschieden am 23.12.2026 vom Gründer: Jev bekommt den zusammengezählten Lernstand einer Session. Zweiter
 * Versuch nach seiner Rückmeldung, Jev verstehe die Zahlen nicht: Der Code deutet sie und schreibt in ganzen Sätzen,
 * was der Stand für die Person bedeutet, in den Wörtern, mit denen sie ihren Wunsch tippt. Fünf Angaben: Fortschritt,
 * Stand der Lernziele, die Zeit bis alles sitzt wie auf Übersicht und Themenseite, Umfang, zuletzt gelernt. Eine Angabe
 * ohne Daten fehlt.
 */
export function lernstandSaetze(k: Kandidat, jetzt: number): string {
  const alle = k.staende.length;
  const gezeigt = k.staende.filter((s) => s !== "open").length;
  if (k.status !== "abgeschlossen" && k.gelerntAm === null && gezeigt === 0 && k.gruppen.erledigt === 0) {
    const saetze = ["Die Session ist neu, die Person hat noch nicht damit begonnen. Alles darin ist neu für sie."];
    if (alle > 0) saetze.push(...zeitUndUmfang(k));
    return saetze.join(" ");
  }
  const saetze: string[] = [];
  if (k.status === "abgeschlossen") saetze.push("Die Session ist abgeschlossen.");
  else if (k.gruppen.alle > 0) {
    const verb = k.gruppen.erledigt === 1 ? "ist" : "sind";
    saetze.push(`Die Session ist angefangen und nicht fertig, ${String(k.gruppen.erledigt)} von ${String(k.gruppen.alle)} Teilen ${verb} erledigt.`);
  } else saetze.push("Die Session ist angefangen und nicht fertig.");
  if (gezeigt > 0) {
    const anteil = k.staende.filter((s) => OHNE_HILFE.includes(s)).length / alle;
    saetze.push(
      anteil === 1
        ? "Die Person kann alles davon gut."
        : anteil >= ANTEIL_MEISTE
          ? "Die Person kann das meiste davon gut, aber nicht alles."
          : anteil >= ANTEIL_EINIGES
            ? "Die Person kann einiges davon gut, vieles aber noch nicht."
            : anteil > 0
              ? "Die Person kann das meiste davon noch nicht."
              : "Die Person kann noch nichts davon gut.",
    );
    saetze.push(k.staende.includes("wrong") ? "Sie macht hier noch Fehler." : "Sie macht hier keine Fehler.");
  }
  saetze.push(...zeitUndUmfang(k));
  if (k.gelerntAm !== null) {
    const tage = Math.floor((jetzt - k.gelerntAm) / TAG_MS);
    if (tage >= TAGE_LANGE) saetze.push(`Die Person hat lange nicht darin gelernt, zuletzt ${tageText(tage)}.`);
    else if (tage <= TAGE_KUERZLICH) saetze.push(`Die Person hat kürzlich darin gelernt, zuletzt ${tageText(tage)}.`);
    else saetze.push(`Die Person hat zuletzt ${tageText(tage)} darin gelernt.`);
  }
  return saetze.join(" ");
}

/** Die Zeit bis alles sitzt, dieselbe Zahl wie "Noch etwa ..." auf Übersicht und Themenseite, und der Umfang. */
function zeitUndUmfang(k: Kandidat): string[] {
  const saetze: string[] = [];
  const minuten = angepassteMinuten(minutenBisAllesSitzt(k.staende.map((stand) => ({ stand }))), k.faktor, k.kontoFaktor);
  if (minuten > 0) {
    const wie = minuten <= MINUTEN_KURZ ? ", das ist kurz" : minuten >= MINUTEN_LANG ? ", das ist lang" : "";
    saetze.push(`Bis alles sitzt, braucht sie noch etwa ${String(minuten)} ${minuten === 1 ? "Minute" : "Minuten"}${wie}.`);
  }
  const ziele = `${String(k.staende.length)} ${k.staende.length === 1 ? "Lernziel" : "Lernziele"}`;
  if (k.staende.length > 0 && k.karten > 0) saetze.push(`Die Session hat ${ziele} und ${String(k.karten)} ${k.karten === 1 ? "Karte" : "Karten"} zum Abfragen.`);
  else if (k.staende.length > 0) saetze.push(`Die Session hat ${ziele}.`);
  return saetze;
}

export function lageDerLernsuche(eingabe: string): string {
  return `Eine Person öffnet ihre Lernplattform und schreibt, was sie als Nächstes lernen will:\n${eingabe}`;
}

/**
 * Die Aussage, deren Wahrscheinlichkeit Jev für eine Session nennt: Namen von Session, Thema und Lernzielen und seit
 * Ticket 429 der Lernstand in Sätzen. Der Stand einzelner Lernziele, Sicherheit, Bewertungen und Antworten gehen nicht an
 * Jev (entschieden am 23.12.2026 vom Gründer). Die Aussage deckt Eingaben mit Gebiet, mit Wunsch an die Lerneinheit und
 * mit beidem ab. Probe vom 23.12.2026: In dieser Form finden Eingaben mit Gebiet dasselbe wie ohne Lernstand; die frühere
 * Form "passt zu dem, was die Person jetzt lernen will" liess "Herzschwäche" auch "EKG-Grundlagen" finden.
 */
export function aussageZur(k: Kandidat, jetzt: number): string {
  const lernziele = k.lernziele.join("; ").slice(0, ZEICHEN_LERNZIELE);
  return (
    "Die Person will jetzt diese Lerneinheit lernen.\n" +
    "Die Eingabe kann ein Gebiet nennen, einen Wunsch an die Lerneinheit oder beides. Ein Gebiet passt, wenn die " +
    "Lerneinheit es behandelt, auch unter einem anderen Wort, etwa einem Alltagswort statt des Fachworts, oder als " +
    "Teilgebiet. Ein Wunsch passt, wenn der Lernstand ihn erfüllt, etwa etwas, das die Person gut kann, etwas Kurzes, " +
    "etwas Neues oder lange nicht Gelerntes. Alles, was die Eingabe nennt, muss passen.\n" +
    `Lerneinheit: ${k.name}` +
    (k.thema ? `\nThema: ${k.thema}` : "") +
    (lernziele ? `\nLernziele: ${lernziele}` : "") +
    `\nLernstand: ${lernstandSaetze(k, jetzt)}`
  );
}

/**
 * Die Aussagen einer einzigen Anfrage, die unter `ZEICHEN_JE_ANFRAGE` bleibt. Passen nicht alle Sessions hinein, fallen
 * die weg, mit denen die Person am längsten nicht gelernt hat (Ticket 267, entschieden am 20.12.2026 vom Gründer).
 */
function aussagenWaehlen(kandidaten: Kandidat[], jetzt: number): Record<string, string> {
  const aussagen: Record<string, string> = {};
  let laenge = 0;
  for (const k of [...kandidaten].sort((a, b) => b.zuletztGelernt - a.zuletztGelernt)) {
    const aussage = aussageZur(k, jetzt);
    laenge += aussage.length;
    if (laenge > ZEICHEN_JE_ANFRAGE) break;
    aussagen[k.id] = aussage;
  }
  return aussagen;
}

/** Name, Thema und Lernziele einer Session als ein Text, worin die Stichwortsuche sucht. */
function kandidatText(k: Kandidat): string {
  return [k.name, k.thema ?? "", ...k.lernziele].join("\n");
}

/**
 * Stichwortsuche nach Ticket 323 wie die Suche der Seitenleiste (`passung`): 0, wenn die Session nicht passt, sonst 1
 * plus die Zahl der Wörter der Eingabe ohne Füllwörter, die in Name, Thema oder Lernzielen stehen.
 */
export function stichwortTreffer(eingabe: string, k: Kandidat): number {
  const wert = passung(kandidatText(k), anfrageZerlegen(eingabe));
  return wert === null ? 0 : wert + 1;
}

/**
 * Macht aus den bewerteten Sessions die Liste der Übersicht: nur was passt, das Passendste zuerst, bei Gleichstand die
 * neuere Session (`kandidaten` kommen neueste zuerst). Eine Session mit Karten steht zweimal da, als Session und als
 * Kartendeck: zuerst die Session, solange sie offen ist, sonst zuerst das Deck. Höchstens `LERNSUCHE_HOECHSTENS`.
 */
export function trefferOrdnen(kandidaten: Kandidat[], wert: (k: Kandidat) => number, schwelle: number): Lerntreffer[] {
  const passend = kandidaten
    .map((k, i) => ({ k, i, w: wert(k) }))
    .filter((x) => x.w >= schwelle)
    .sort((a, b) => b.w - a.w || a.i - b.i);
  const treffer: Lerntreffer[] = [];
  for (const { k } of passend) {
    const alsSession: Lerntreffer = { art: "session", id: k.id, name: k.name, thema: k.thema, status: k.status, karten: k.karten };
    const alsDeck: Lerntreffer = { ...alsSession, art: "deck" };
    if (k.karten === 0) treffer.push(alsSession);
    else if (k.status === "abgeschlossen") treffer.push(alsDeck, alsSession);
    else treffer.push(alsSession, alsDeck);
  }
  return treffer.slice(0, LERNSUCHE_HOECHSTENS);
}

/** Alle Sessions der Person oder eines ihrer Themen, neueste zuerst. Row-Level Security lässt nur eigene Zeilen durch. */
async function kandidatenLesen(tx: AppDb, themaId: string | undefined): Promise<Kandidat[]> {
  const sessions = await tx
    .select({ id: session.id, name: session.name, status: session.status, thema: thema.name, faktor: thema.lernzeitFaktor, angelegtAm: session.angelegtAm })
    .from(session)
    .leftJoin(thema, eq(thema.id, session.themaId))
    .where(themaId === undefined ? undefined : eq(session.themaId, themaId))
    .orderBy(desc(session.angelegtAm), desc(session.id));
  const ziele = await tx
    .select({ sessionId: sessionLernziel.sessionId, wortlaut: lernziel.wortlaut, stand: lernziel.stand })
    .from(sessionLernziel)
    .innerJoin(lernziel, eq(lernziel.id, sessionLernziel.lernzielId));
  // Nur Karten, die die Ansicht "Breit" abfragt (`FILTER` in wiederholen.ts). Sonst öffnete ein Treffer ein leeres Deck.
  const karten = await tx
    .select({ sessionId: karteikarte.sessionId, n: sql<number>`count(*)::int` })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .where(ne(lernziel.stand, "open"))
    .groupBy(karteikarte.sessionId);
  const minuten = await tx
    .select({ sessionId: aktivitaet.sessionId, zuletzt: max(aktivitaet.minute) })
    .from(aktivitaet)
    .where(isNotNull(aktivitaet.sessionId))
    .groupBy(aktivitaet.sessionId);
  const bewertet = await tx
    .select({ sessionId: karteikarte.sessionId, zuletzt: sql<string | null>`max(${karteikarte.fsrs}->>'last_review')` })
    .from(karteikarte)
    .where(isNotNull(karteikarte.sessionId))
    .groupBy(karteikarte.sessionId);
  const gruppen = await tx.select({ sessionId: schritt.sessionId, status: schritt.status }).from(schritt);
  // Row-Level Security lässt nur die eigene Zeile der Person durch.
  const [konto] = await tx.select({ zeitfaktor: person.zeitfaktor }).from(person);
  return sessions.map(({ angelegtAm, ...s }) => {
    const gelernt = Math.max(
      minuten.find((x) => x.sessionId === s.id)?.zuletzt?.getTime() ?? 0,
      Date.parse(bewertet.find((x) => x.sessionId === s.id)?.zuletzt ?? "") || 0,
    );
    const eigene = ziele.filter((z) => z.sessionId === s.id);
    const plan = gruppen.filter((g) => g.sessionId === s.id);
    return {
      ...s,
      kontoFaktor: konto?.zeitfaktor ?? 1,
      zuletztGelernt: Math.max(angelegtAm.getTime(), gelernt),
      gelerntAm: gelernt > 0 ? gelernt : null,
      lernziele: eigene.map((z) => z.wortlaut),
      staende: eigene.map((z) => z.stand),
      gruppen: { erledigt: plan.filter((g) => g.status === "erledigt").length, alle: plan.length },
      karten: karten.find((x) => x.sessionId === s.id)?.n ?? 0,
    };
  });
}

const anfrageSchema = z.object({ q: z.string().trim().min(1).max(500), thema: z.uuid().optional() });

/**
 * GET /api/lernsuche?q=…: die Sessions und Kartendecks der Person, die zur Eingabe passen, mit `thema` nur die dieses Themas
 * (Ticket 570). `jev` null: Der Server hat
 * kein Jev. Ohne eingetragenen Schlüssel (Ticket 261) ordnet ebenfalls die Stichwortsuche.
 */
export function lernsucheRouten(db: Datenbank, jev: Jev | null, kostenlimit: Kostenlimit | null, jetzt: () => Date = () => new Date()) {
  const routen = new Hono<Angemeldet>();
  routen.get("/lernsuche", async (c) => {
    const anfrage = anfrageSchema.safeParse(c.req.query());
    if (!anfrage.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { q, thema: themaId } = anfrage.data;
    const personId = c.var.personId;
    // Ticket 323: Wortfolgen in Anführungszeichen müssen genau so in Name, Thema oder Lernzielen stehen. Nur diese
    // Sessions gehen an Jev; passt keine, geht nichts hinaus.
    const { genau } = anfrageZerlegen(q);
    const kandidaten = (await alsPerson(db, personId, (tx) => kandidatenLesen(tx, themaId))).filter((k) => genau.every((p) => genauMuster(p).test(kandidatText(k))));
    if (kandidaten.length === 0) return c.json<Lernsuche>({ geordnetVon: "stichwort", treffer: [] });

    const mitJev = async (): Promise<Lernsuche | null> => {
      if (!jev) return null;
      try {
        // Ticket 261: Der Administrator kann den Schlüssel im laufenden Betrieb eintragen oder löschen.
        if (!(await jev.eingerichtet()) && !(await jev.eigener(personId))) return null;
        // Das Kostenlimit gilt nur für Aufrufe über den Schlüssel von turned, wie bei Jev sonst (Ticket 202).
        if (kostenlimit && !(await jev.eigener(personId)) && (await kostenlimit.pruefen(personId, jetzt())).erreicht) return null;
        const werte = await jev.bewerten(lageDerLernsuche(q), aussagenWaehlen(kandidaten, jetzt().getTime()), { personId, sessionId: null });
        return { geordnetVon: "jev", treffer: trefferOrdnen(kandidaten, (k) => werte[k.id] ?? 0, LERNSUCHE_SCHWELLE) };
      } catch (fehler) {
        console.warn(`Lernsuche: Jev fiel aus, die Stichwortsuche ordnet. ${fehler instanceof Error ? fehler.message : String(fehler)}`);
        return null;
      }
    };
    const ergebnis = (await mitJev()) ?? { geordnetVon: "stichwort" as const, treffer: trefferOrdnen(kandidaten, (k) => stichwortTreffer(q, k), 1) };
    return c.json<Lernsuche>(ergebnis);
  });
  return routen;
}
