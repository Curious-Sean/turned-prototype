import { Hono } from "hono";
import { and, desc, eq, inArray, isNotNull, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { lernsucheAnfrageSchema, RUECKFRAGEN_HOECHSTENS, type Fehler, type Lernsuche, type Lerntreffer, type Stand, type Suchantwort } from "../shared/schemas";
import { anfrageZerlegen, genauMuster, passung } from "../shared/freitext";
import { angepassteMinuten, minutenBisAllesSitzt } from "../web/themenstand";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { aktivitaet, karteikarte, lernziel, person, schritt, session, sessionDokument, sessionLernziel, thema } from "./db/schema";
import type { Bedeutung } from "./bedeutung";
import { KeinSchluessel, type Gateway } from "./gateway";
import { eingabeLesen, type Angemeldet } from "./http";
import { modellFehler } from "./modellfehler";
import { rueckfragenKuerzen } from "./rueckfragen";
import { suchen, type NachSinn } from "./suche";
import { REGELN_FUER_ALLE } from "./turny";

// Ticket 258: Die Person schreibt auf der Übersicht, was sie als Nächstes lernen will. Die Stichwortsuche
// findet ihre Sessions und Kartendecks nach Name, Thema und Lernzielen. Ticket 697: Mit Cohere kommen Sessions dazu, deren
// Dokumente nach Bedeutung passen, über dieselbe Suche wie überall (`suchen`). An Cohere geht dabei von der Übersicht nur
// die Eingabe, nicht Name, Thema oder Lernziele.
// Ticket 786, entschieden am 01.01.2027 vom Gründer: Auf der Übersicht und der Themenseite wählt und ordnet das Sprachmodell der Person, wie vor
// Ticket 693 Jev, und fragt bei einer mehrdeutigen Eingabe zurück. Die Suche oben bleibt für
// Anführungszeichen und wenn kein Modell antwortet.

/** So viele Treffer zeigt die Übersicht höchstens (entschieden am 20.12.2026 vom Gründer). */
const LERNSUCHE_HOECHSTENS = 5;
/** So viel Text über Sessions geht höchstens an das Modell. Was nicht passt, fällt weg, am längsten nicht Gelerntes zuerst (Ticket 267). */
const ZEICHEN_JE_ANFRAGE = 144_000;
/** Die Lernziele einer Session gehen nur bis zu dieser Länge an das Modell, damit eine Session die Anfrage nicht füllt. */
const ZEICHEN_LERNZIELE = 600;

/** Eine Session der Person mit dem, worin die Stichwortsuche sucht: Name, Thema und Wortlaut der Lernziele. */
interface Kandidat {
  id: string;
  name: string;
  thema: string | null;
  lernziele: string[];
  status: Lerntreffer["status"];
  karten: number;
}

/** Was das Sprachmodell zusätzlich von einer Session sieht (Ticket 429, 786). */
interface KandidatMitStand extends Kandidat {
  /** Die Lernziele, die Turny sehen darf: ohne die aus dem Kontext entfernten. */
  sichtbar: string[];
  /** Der Stand jedes Lernziels. Das Modell bekommt nur die Deutung aller zusammen. */
  staende: Stand[];
  /** Die Lernzielgruppen des Plans. */
  gruppen: { erledigt: number; alle: number };
  /** Wann die Person zuletzt darin lernte oder eine Karte bewertete, Millisekunden. null: nie. */
  gelerntAm: number | null;
  /** Wie `gelerntAm`, sonst wann sie die Session anlegte. */
  zuletzt: number;
  /** Der Lernzeit-Faktor des Themas (Ticket 341) und der des Kontos (Ticket 431). */
  faktor: number | null;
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
 * Ticket 429, entschieden am 23.12.2026 vom Gründer: das Modell bekommt den zusammengezählten Lernstand einer Session,
 * damals Jev, seit Ticket 786 das Sprachmodell. Der Code deutet die Zahlen und schreibt in ganzen Sätzen,
 * was der Stand für die Person bedeutet, in den Wörtern, mit denen sie ihren Wunsch tippt. Fünf Angaben: Fortschritt,
 * Stand der Lernziele, die Zeit bis alles sitzt wie auf Übersicht und Themenseite, Umfang, zuletzt gelernt. Eine Angabe
 * ohne Daten fehlt.
 */
export function lernstandSaetze(k: KandidatMitStand, jetzt: number): string {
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
function zeitUndUmfang(k: KandidatMitStand): string[] {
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

const REGELN_LERNSUCHE = `Auftrag: Die Person öffnet turned und schreibt in <eingabe>, was sie jetzt lernen will. Wähl aus <sessions> die Sessions, die dazu passen.

Eine Session passt, wenn sie alles erfüllt, was die Eingabe nennt:
- Ein Gebiet: Die Session behandelt es, auch unter einem anderen Wort, etwa einem Alltagswort statt des Fachworts, oder als Teilgebiet.
- Ein Wunsch an die Session: Ihr Lernstand erfüllt ihn, etwa etwas Kurzes, etwas Neues, etwas, das die Person gut kann oder lange nicht gelernt hat.

Ergebnis:
- "treffer": die Nummern der passenden Sessions, die passendste zuerst, höchstens ${String(LERNSUCHE_HOECHSTENS)}. Leer, wenn keine passt.
- "rueckfragen": meist leer. Frag nur, wenn die Eingabe mehrere Lesarten hat, die zu verschiedenen Sessions führen, und <antworten> fehlt. Dann bleibt "treffer" leer. Höchstens ${String(RUECKFRAGEN_HOECHSTENS)}, die wichtigste zuerst, jede für sich beantwortbar, in der Sprache der Eingabe. "antworten": zwei bis vier Lesarten, je wenige Wörter, deine Empfehlung zuerst. Zu jeder gibt es mindestens eine passende Session.

Steht <antworten> da, hat die Person deine Fragen beantwortet oder übersprungen. Wähl dann mit der wahrscheinlichsten Lesart.`;

const auswahlSchema = z.object({
  treffer: z.array(z.number()),
  rueckfragen: z.array(z.object({ frage: z.string(), antworten: z.array(z.string()) })).default([]),
});

/** Eine Session, wie das Modell sie sieht. Stand einzelner Lernziele, Sicherheit, Bewertungen und Antworten gehen nicht hinaus (Ticket 429). */
function sessionText(k: KandidatMitStand, nr: number, jetzt: number): string {
  const lernziele = k.sichtbar.join("; ").slice(0, ZEICHEN_LERNZIELE);
  return [`${String(nr)}. ${k.name}`, ...(k.thema ? [`Thema: ${k.thema}`] : []), ...(lernziele ? [`Lernziele: ${lernziele}`] : []), `Lernstand: ${lernstandSaetze(k, jetzt)}`].join("\n");
}

/** Lässt das Sprachmodell wählen. `antworten` undefined: erste Runde, sonst fragt es nicht mehr. Wirft wie `Gateway.geformt`. */
async function mitModell(gateway: Pick<Gateway, "geformt">, personId: string, kandidaten: KandidatMitStand[], eingabe: string, antworten: Suchantwort[] | undefined): Promise<Lernsuche> {
  const jetzt = Date.now();
  const gezeigt: KandidatMitStand[] = [];
  const texte: string[] = [];
  let laenge = 0;
  for (const k of [...kandidaten].sort((a, b) => b.zuletzt - a.zuletzt)) {
    const text = sessionText(k, gezeigt.length + 1, jetzt);
    laenge += text.length;
    if (laenge > ZEICHEN_JE_ANFRAGE) break;
    gezeigt.push(k);
    texte.push(text);
  }
  const geklaert = antworten === undefined ? "" : `\n<antworten>\n${antworten.length === 0 ? "übersprungen" : antworten.map((a) => `${a.frage} ${a.antwort}`).join("\n")}\n</antworten>`;
  const wahl = await gateway.geformt(
    {
      personId,
      zweck: "suche",
      regeln: [REGELN_FUER_ALLE, REGELN_LERNSUCHE].join("\n\n"),
      rahmen: "",
      verlauf: [{ rolle: "person", text: `<sessions>\n${texte.join("\n\n")}\n</sessions>\n<eingabe>\n${eingabe}\n</eingabe>${geklaert}` }],
      form: `{"treffer":[3,1],"rueckfragen":[{"frage":"…","antworten":["…","…"]}]}`,
      denktiefe: "niedrig",
    },
    auswahlSchema,
  );
  const rueckfragen = antworten === undefined ? rueckfragenKuerzen(wahl.rueckfragen) : [];
  if (rueckfragen.length > 0) return { treffer: [], rueckfragen };
  return { treffer: trefferListe([...new Set(wahl.treffer)].flatMap((nr) => gezeigt[nr - 1] ?? [])) };
}

/** Name, Thema und Lernziele einer Session als ein Text, worin die Stichwortsuche sucht. */
function kandidatText(k: Kandidat): string {
  return [k.name, k.thema ?? "", ...k.lernziele].join("\n");
}

/**
 * Stichwortsuche nach Ticket 323 wie die Suche der Seitenleiste (`passung`): 0, wenn die Session nicht passt, sonst 1
 * plus die Zahl der Wörter der Eingabe ohne Füllwörter, die in Name, Thema oder Lernzielen stehen.
 */
function stichwortTreffer(eingabe: string, k: Kandidat): number {
  const wert = passung(kandidatText(k), anfrageZerlegen(eingabe));
  return wert === null ? 0 : wert + 1;
}

/** Was nach Stichwort passt, das Passendste zuerst, bei Gleichstand die neuere Session (`kandidaten` kommen neueste zuerst). */
function nachStichwort(kandidaten: Kandidat[], eingabe: string): Kandidat[] {
  return kandidaten
    .map((k) => ({ k, w: stichwortTreffer(eingabe, k) }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.w - a.w)
    .map((x) => x.k);
}

/** Ticket 697: die Sessions, deren Dokumente nach Bedeutung passen, in der Reihenfolge der Dokumentsuche. */
async function nachDokumenten(tx: AppDb, kandidaten: Kandidat[], eingabe: string, sinn: NachSinn): Promise<Kandidat[]> {
  const zeilen = await tx
    .select({ sessionId: sessionDokument.sessionId, dokumentId: sessionDokument.dokumentId })
    .from(sessionDokument)
    .where(and(inArray(sessionDokument.sessionId, kandidaten.map((k) => k.id)), ne(sessionDokument.zustand, "entfernt")));
  const treffer = await suchen(tx, eingabe, { dokumentIds: [...new Set(zeilen.map((z) => z.dokumentId))] }, sinn);
  return treffer.flatMap((t) => kandidaten.filter((k) => zeilen.some((z) => z.sessionId === k.id && z.dokumentId === t.dokumentId)));
}

/**
 * Die Liste der Übersicht aus den passenden Sessions, die passendste zuerst. Eine Session mit Karten steht zweimal da, als Session und als Kartendeck: zuerst die Session, solange
 * sie offen ist, sonst zuerst das Deck. Höchstens `LERNSUCHE_HOECHSTENS`.
 */
function trefferListe(passend: Kandidat[]): Lerntreffer[] {
  const treffer: Lerntreffer[] = [];
  for (const k of passend) {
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
    .select({ id: session.id, name: session.name, status: session.status, thema: thema.name })
    .from(session)
    .leftJoin(thema, eq(thema.id, session.themaId))
    .where(themaId === undefined ? undefined : eq(session.themaId, themaId))
    .orderBy(desc(session.angelegtAm), desc(session.id));
  const ziele = await tx
    .select({ sessionId: sessionLernziel.sessionId, wortlaut: lernziel.wortlaut })
    .from(sessionLernziel)
    .innerJoin(lernziel, eq(lernziel.id, sessionLernziel.lernzielId));
  // Nur Karten, die die Ansicht "Breit" abfragt (`FILTER` in wiederholen.ts). Sonst öffnete ein Treffer ein leeres Deck.
  const karten = await tx
    .select({ sessionId: karteikarte.sessionId, n: sql<number>`count(*)::int` })
    .from(karteikarte)
    .innerJoin(lernziel, eq(lernziel.id, karteikarte.lernzielId))
    .where(ne(lernziel.stand, "open"))
    .groupBy(karteikarte.sessionId);
  return sessions.map((s) => ({
    ...s,
    lernziele: ziele.filter((z) => z.sessionId === s.id).map((z) => z.wortlaut),
    karten: karten.find((x) => x.sessionId === s.id)?.n ?? 0,
  }));
}

/** Die Sessions der Person oder eines ihrer Themen mit ihrem Lernstand, für das Sprachmodell. */
async function mitStandLesen(tx: AppDb, themaId: string | undefined): Promise<KandidatMitStand[]> {
  const kandidaten = await kandidatenLesen(tx, themaId);
  const sessions = await tx.select({ id: session.id, angelegtAm: session.angelegtAm, faktor: thema.lernzeitFaktor }).from(session).leftJoin(thema, eq(thema.id, session.themaId));
  const ziele = await tx
    .select({ sessionId: sessionLernziel.sessionId, wortlaut: lernziel.wortlaut, stand: lernziel.stand, entfernt: lernziel.ausKontextEntfernt })
    .from(sessionLernziel)
    .innerJoin(lernziel, eq(lernziel.id, sessionLernziel.lernzielId));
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
  return kandidaten.map((k) => {
    const s = sessions.find((x) => x.id === k.id);
    const eigene = ziele.filter((z) => z.sessionId === k.id);
    const plan = gruppen.filter((g) => g.sessionId === k.id);
    const gelernt = Math.max(
      minuten.find((x) => x.sessionId === k.id)?.zuletzt?.getTime() ?? 0,
      Date.parse(bewertet.find((x) => x.sessionId === k.id)?.zuletzt ?? "") || 0,
    );
    return {
      ...k,
      sichtbar: eigene.filter((z) => !z.entfernt).map((z) => z.wortlaut),
      staende: eigene.map((z) => z.stand),
      gruppen: { erledigt: plan.filter((g) => g.status === "erledigt").length, alle: plan.length },
      gelerntAm: gelernt > 0 ? gelernt : null,
      zuletzt: Math.max(s?.angelegtAm.getTime() ?? 0, gelernt),
      faktor: s?.faktor ?? null,
      kontoFaktor: konto?.zeitfaktor ?? 1,
    };
  });
}

const anfrageSchema = z.object({ q: z.string().trim().min(1).max(500), thema: z.uuid().optional() });

/**
 * GET /api/lernsuche?q=…: die Sessions und Kartendecks der Person, die zur Eingabe passen, mit `thema` nur die dieses Themas
 * (Ticket 570). POST /api/lernsuche: dasselbe mit dem Sprachmodell (Ticket 786).
 */
export function lernsucheRouten({ db, gateway, bedeutung = null }: { db: Datenbank; gateway: Pick<Gateway, "geformt">; bedeutung?: Bedeutung | null }) {
  const routen = new Hono<Angemeldet>();

  async function ohneModell(personId: string, q: string, themaId?: string): Promise<Lernsuche> {
    // Ticket 323: Wortfolgen in Anführungszeichen müssen genau so in Name, Thema oder Lernzielen stehen.
    const { frei, genau } = anfrageZerlegen(q);
    const { stichwort, sinn } = await alsPerson(db, personId, async (tx) => {
      const kandidaten = (await kandidatenLesen(tx, themaId)).filter((k) => genau.every((p) => genauMuster(p).test(kandidatText(k))));
      const stichwort = nachStichwort(kandidaten, q);
      // Ticket 697: Anführungszeichen oder kein Cohere heisst reine Stichwortsuche.
      if (genau.length > 0 || frei === "" || bedeutung === null || !(await bedeutung.eingerichtet(personId))) return { stichwort, sinn: [] };
      const sinn = await nachDokumenten(tx, kandidaten, frei, { bedeutung, wer: { personId, sessionId: null } });
      return { stichwort, sinn };
    });
    return { treffer: trefferListe([...new Set([...stichwort, ...sinn])]), ...(stichwort.length === 0 && sinn.length > 0 ? { nurBedeutung: true } : {}) };
  }

  routen.get("/lernsuche", async (c) => {
    const anfrage = anfrageSchema.safeParse(c.req.query());
    if (!anfrage.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    return c.json<Lernsuche>(await ohneModell(c.var.personId, anfrage.data.q, anfrage.data.thema));
  });

  routen.post("/lernsuche", async (c) => {
    const { eingabe, antworten, themaId } = await eingabeLesen(c, lernsucheAnfrageSchema);
    const { personId } = c.var;
    if (anfrageZerlegen(eingabe).genau.length > 0) return c.json<Lernsuche>(await ohneModell(personId, eingabe, themaId));
    const kandidaten = await alsPerson(db, personId, (tx) => mitStandLesen(tx, themaId));
    if (kandidaten.length === 0) return c.json<Lernsuche>({ treffer: [] });
    try {
      return c.json<Lernsuche>(await mitModell(gateway, personId, kandidaten, eingabe, antworten));
    } catch (fehler) {
      const ersatz = await ohneModell(personId, eingabe, themaId);
      if (fehler instanceof KeinSchluessel) return c.json<Lernsuche>(ersatz);
      modellFehler(fehler, "Turny konnte die Übersicht nicht durchsuchen");
      return c.json<Lernsuche>({ ...ersatz, turnyAusgefallen: true });
    }
  });
  return routen;
}
