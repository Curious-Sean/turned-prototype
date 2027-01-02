import { Hono } from "hono";
import { and, asc, desc, eq, isNotNull, max, or, sql } from "drizzle-orm";
import { z } from "zod";
import { anweisung, type Anweisungen } from "./anweisungen";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { aenderung, bewertungspunkt, konzept, mitschrift, nachricht, notiz, person, session, versuch } from "./db/schema";
import { type Gateway } from "./gateway";
import { idAusPfad, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { modellFehler } from "./modellfehler";
import {
  abschnitteSichern,
  abschnittOrdnen,
  alsMarkdown,
  amEndeVon,
  ausEintraegen,
  ausMarkdown,
  eintraege,
  ersetzen,
  fehlendePlatzhalter,
  leererInhalt,
  markdownLesen,
  mitPlatzhaltern,
  platzhalterEinsetzen,
  platzhalterFreistellen,
  stelleUnveraendert,
  svgHerausnehmen,
  type Eintrag,
  type Schreiber,
} from "./mitschrift-inhalt";
import {
  eintraegeGewaehlt,
  fundstellen,
  gewaehlterText,
  gruppierAuftrag,
  gruppierSchema,
  gruppiert,
  NEU_GRUPPIEREN_FORM,
  NEU_SCHREIBEN_FORM,
  neuGeschrieben,
  REGELN_NEU_GRUPPIEREN,
  regelnNeuSchreiben,
  schreibAuftrag,
  schreibSchema,
  stueckText,
  stuecke,
} from "./mitschrift-ordnen";
import { TABELLE_VERKLEBT, tabelleVerklebt } from "./notiz-aus-antwort";
import { inhaltSpeichern, markdownLesen as notizMarkdownLesen, schreiberLesen } from "./notizen";
import { loeschenAntwort } from "./papierkorb";
import { dokumenteLesen, type SessionDokument } from "./session-dokumente";
import { antwortZerlegen, type Abschnitt, type Beleg } from "../shared/antwort";
import { diagrammMarkdown } from "../shared/svg-diagramm";
import { fachzeichenMarkdown } from "../shared/fachzeichen";
import { ABSCHNITT_NAMEN } from "../shared/mitschrift-inhalt";
import {
  inDieMitschriftSchema,
  mitschriftAbschnittSchema,
  mitschriftAendernSchema,
  mitschriftOrdnenSchema,
  type Fehler,
  type Mitschrift,
  type MitschriftAbschnitt,
  type MitschriftBlock,
  type MitschriftOrdnen,
  type MitschriftWeg,
  type ZitatQuelle,
  type NeuGeordnet,
  type NotizBlock,
  type Sprache,
  type Stand,
} from "../shared/schemas";

// Die Mitschrift einer Session, Ticket 28. Siehe 03-lernablauf.md, "Mitschrift", und 02-datenmodell.md, Tabellen
// mitschrift und aenderung. Das günstige Modell schreibt, ausgelöst durch "In die Mitschrift" oder, bei eingeschaltetem
// "Automatisch", durch eine Bewertung (der Hook `nachBewertung`). Die Person sperrt die Mitschrift und nimmt
// mit dem Zurück-Knopf Klick für Klick die jüngste Änderung zurück, vom System oder von Hand (Ticket 263).
// Ticket 186: "In die Mitschrift" kennt zwei Wege, für die ganze Antwort und für markierten Text. "Wörtlich" hängt
// der Code unverändert unten an, ohne Modell. "Umformuliert" schreibt das günstige Modell wie bisher.
// Ticket 204, ADR 0009: Die Mitschrift ist eine Notiz. Ihr Inhalt steht als BlockNote-JSON in `notiz`, die Person
// bearbeitet ihn im Editor der Notizen. Das Modell liest und schreibt Einträge als Markdown, siehe `mitschrift-inhalt.ts`.

/**
 * Regeln für das günstige Modell. Die Person liest die Mitschrift später allein, darum steht jede Aussage mit ihrer
 * Fundstelle da. Was das Modell an einem bestehenden Block ändert, hält der Code als `aenderung` fest.
 */
export const mitschriftRegeln = (anweisungen: Anweisungen) => `Auftrag: die Mitschrift einer Lernsession nachführen.
Wozu: Die Mitschrift ist, was die Person aus der Session mitnimmt. Sie liest sie Wochen später ohne Gespräch, zum Nachlesen und vor der Prüfung. Sie hat drei Abschnitte:
- "faehigkeiten": was die Person tun kann, etwa ein Vorgehen oder eine Abwägung.
- "konzepte": ein Block pro Konzept, mit den Fakten, die es tragen.
- "fakten": einzelne Fakten, die zu keinem Konzept gehören.

Unter "Mitschrift bisher:" steht jeder bestehende Block hinter seiner Marke wie [B2], nach Abschnitten. Unter "Neu:" steht, was hinein soll. Bring jede Aussage unter "Neu:" genau einmal in die Mitschrift:
- Gehört sie zu einem bestehenden Block, schreib diesen Block neu: "ersetzt" ist seine Marke, "inhalt" der ganze neue Block. Was im Block stand, bleibt darin.
- Gehört sie zu keinem, schreib einen neuen Block mit "abschnitt".
- Steht sie schon in der Mitschrift, bleibt sie, wo sie ist.

${anweisung(anweisungen, "mitschrift")}

Jeder Block:
- beginnt mit einer Zeile "### " und dem Namen des Konzepts, der Fähigkeit oder des Themas seiner Fakten.
- nennt hinter jeder Aussage ihre Fundstelle in Klammern, so wie sie unter "Neu:" steht, etwa (skript.pdf S. 3).
- behält jeden Platzhalter wie [Bild 1] unverändert auf einer eigenen Zeile, an der Stelle im Text, zu der er gehört. Ein Platzhalter steht für ein Bild, eine Skizze, ein Diagramm oder eine Einbettung. Steht "[Neues Diagramm 1]" unter "Neu:", kommt es auf dieselbe Weise in den Block, dessen Aussagen es zeigt.
- behält jeden Codeblock wie \`\`\`math, \`\`\`smiles, \`\`\`abc oder \`\`\`circuitikz wörtlich, bei der Aussage, die er zeigt.
Schreib in der Sprache unter "Neu:" und nur, was dort oder in der Mitschrift steht.

Steht über der Mitschrift "Gesperrt", hat die Person sie so festgehalten. Dann schreibst du nur neue Blöcke.

Fertig bist du, wenn jede Aussage unter "Neu:" genau einmal in der Mitschrift steht.

Gibt es nichts zu schreiben, bleibt "bloecke" leer.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const MITSCHRIFT_FORM = `{"bloecke":[{"abschnitt":"konzepte","inhalt":"### ..."},{"ersetzt":"B2","inhalt":"### ..."}]}`;

/** Was das Modell liefert. Das Gateway prüft es und fordert bei falscher Form einmal neu an. */
const antwortSchema = z.object({
  bloecke: z
    .array(
      z.object({
        abschnitt: mitschriftAbschnittSchema.optional(),
        ersetzt: z.string().trim().optional(),
        // Ticket 440: Wo die Umbrüche standen, weiss der Code nicht. Darum schreibt das Modell den Block noch einmal.
        inhalt: z
          .string()
          .trim()
          .min(1)
          .max(20_000)
          .refine((t) => !tabelleVerklebt(t), { error: TABELLE_VERKLEBT }),
      }),
    )
    .max(30),
});

const ABSCHNITTE = mitschriftAbschnittSchema.options;

/**
 * Stand, mit dem ein Konzept bei "Automatisch" in die Mitschrift kommt (03-lernablauf.md, "Mitschrift"). "told" fehlt:
 * Ein gesagtes Konzept kommt erst, wenn eine spätere Antwort in eigenen Worten ihm einen dieser Stände gibt.
 */
const KOMMT_HINEIN: Stand[] = ["retained", "unaided", "unaided_now", "hinted", "selbst"];

/** Die Mitschrift der Session als Markdown, für Turny (Ticket 174). Leer: noch nichts geschrieben. */
export async function mitschriftLesen(tx: AppDb, sessionId: string, sprache: Sprache): Promise<string> {
  const stand = await standLesen(tx, "", sessionId, { anlegen: false, sperren: false });
  if (!stand) return "";
  return alsMarkdown(eintraege(stand.inhalt, new Set(stand.m.anfaenge)), ABSCHNITT_NAMEN[sprache], await schreiberLesen(tx, stand.inhalt));
}

/** Die Fundstelle als Name des Dokuments mit Seite oder Zeitmarke. Ohne bekanntes Dokument die Marke wie im Gespräch. */
function fundstelle(beleg: Beleg, dokumente: SessionDokument[]): string {
  const name = dokumente.find((d) => d.kurz === beleg.dokument)?.dateiname ?? beleg.dokument;
  return beleg.seite !== null ? `[${name} S. ${String(beleg.seite)}]` : `[${name} ${beleg.zeitmarke ?? ""}]`;
}

/**
 * Turnys Antwort, wie sie ans Modell geht: die Aussagen mit dem Namen des Dokuments statt des Kürzels, denn die
 * Mitschrift steht später ohne die Kürzel der Session. Die Frage am Ende gehört nicht hinein.
 */
function antwortAlsText(text: string, dokumente: SessionDokument[]): string {
  const z = antwortZerlegen(text);
  const satz = (a: Abschnitt) => (a.beleg ? `${a.text.trim()} ${fundstelle(a.beleg, dokumente)}` : a.text.trim());
  const teile = [...z.abschnitte, ...(z.hinweis?.abschnitte ?? [])].map(satz).filter((s) => s !== "");
  const diagramme = (z.diagramme ?? []).map(diagrammMarkdown);
  return [teile.join(" "), ...diagramme, ...(z.fachzeichen ?? []).map(fachzeichenMarkdown)].filter((t) => t !== "").join("\n\n");
}

/** Was neu in die Mitschrift soll, und woher es kommt. */
interface Neues {
  text: string;
  /** Die Antwort von Turny, die die Person ganz mit "In die Mitschrift" schickte. Fehlt beim Nachführen und bei markiertem Text. */
  nachrichtId?: string;
}

/**
 * Ticket 204: die Einträge jeder Mitschrift, die die Person sehen kann, als Markdown, nach ID der Mitschrift. Mit
 * `sessionId` nur die Mitschrift dieser Session. `blockIds`: alle Blöcke im Inhalt.
 */
export async function alleEintraegeLesen(
  tx: AppDb,
  sessionId?: string,
): Promise<Map<string, { eintraege: { id: string; abschnitt: MitschriftAbschnitt; inhalt: string }[]; blockIds: Set<string> }>> {
  const zeilen = await tx
    .select({ mitschriftId: notiz.mitschriftId, inhalt: notiz.inhalt, anfaenge: mitschrift.anfaenge })
    .from(notiz)
    .innerJoin(mitschrift, eq(mitschrift.id, notiz.mitschriftId))
    .where(sessionId === undefined ? undefined : eq(mitschrift.sessionId, sessionId));
  const ergebnis = new Map<string, { eintraege: { id: string; abschnitt: MitschriftAbschnitt; inhalt: string }[]; blockIds: Set<string> }>();
  for (const z of zeilen) {
    if (z.mitschriftId === null) continue;
    const inhalt = abschnitteSichern(z.inhalt);
    const schreiben = await schreiberLesen(tx, inhalt);
    ergebnis.set(z.mitschriftId, {
      eintraege: eintraege(inhalt, new Set(z.anfaenge)).map((e) => ({ id: e.bloecke[0]?.id ?? "", abschnitt: e.abschnitt, inhalt: schreiben(e.bloecke) })),
      blockIds: new Set(inhalt.map((b) => b.id)),
    });
  }
  return ergebnis;
}

type MitschriftZeile = typeof mitschrift.$inferSelect;

/** Die Mitschrift einer Session mit dem Inhalt ihrer Notiz (Ticket 204, ADR 0009). */
interface MitschriftStand {
  m: MitschriftZeile;
  notizId: string;
  inhalt: NotizBlock[];
}

/**
 * Die Mitschrift der Session mit ihrer Notiz. `anlegen`: Fehlt die Mitschrift und gibt es die Session, legt der Code
 * sie an, sonst ist das Ergebnis null. Die Notiz legt er immer an, wenn sie fehlt. `sperren`: sperrt die Zeile der
 * Mitschrift bis zum Ende der Transaktion, für alles, was danach schreibt.
 */
async function standLesen(tx: AppDb, personId: string, sessionId: string, { anlegen, sperren }: { anlegen: boolean; sperren: boolean }): Promise<MitschriftStand | null> {
  const lesen = async () => {
    const abfrage = tx.select().from(mitschrift).where(eq(mitschrift.sessionId, sessionId));
    const [m] = sperren ? await abfrage.for("update") : await abfrage;
    return m ?? null;
  };
  let m = await lesen();
  if (!m && anlegen) {
    const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId));
    if (!s) return null;
    await tx.insert(mitschrift).values({ personId, sessionId }).onConflictDoNothing();
    m = await lesen();
  }
  if (!m) return null;
  const [n] = await tx.select({ id: notiz.id, inhalt: notiz.inhalt }).from(notiz).where(eq(notiz.mitschriftId, m.id));
  if (n) return { m, notizId: n.id, inhalt: abschnitteSichern(n.inhalt) };
  const inhalt = leererInhalt();
  await tx.insert(notiz).values({ personId: m.personId, mitschriftId: m.id, inhalt, markdown: await notizMarkdownLesen(tx, inhalt) }).onConflictDoNothing();
  const [neu] = await tx.select({ id: notiz.id, inhalt: notiz.inhalt }).from(notiz).where(eq(notiz.mitschriftId, m.id));
  if (!neu) throw new Error("Notiz der Mitschrift nicht angelegt");
  return { m, notizId: neu.id, inhalt: neu.inhalt };
}

/**
 * Speichert `inhalt` als neuen Inhalt der Mitschrift und zählt die Fassung hoch. `anfaenge` und `angehaengt` behalten
 * nur IDs, die im Inhalt stehen.
 */
async function speichern(
  tx: AppDb,
  stand: MitschriftStand,
  inhalt: NotizBlock[],
  { anfaenge = stand.m.anfaenge, angehaengt = stand.m.angehaengt }: { anfaenge?: Iterable<string>; angehaengt?: Iterable<string> } = {},
): Promise<void> {
  const neu = abschnitteSichern(inhalt);
  await inhaltSpeichern(tx, stand.m.personId, stand.notizId, stand.inhalt, neu);
  const da = new Set(neu.map((b) => b.id));
  const [m] = await tx
    .update(mitschrift)
    .set({
      fassung: stand.m.fassung + 1,
      anfaenge: [...new Set(anfaenge)].filter((id) => da.has(id)),
      angehaengt: [...new Set(angehaengt)].filter((id) => da.has(id)),
    })
    .where(eq(mitschrift.id, stand.m.id))
    .returning();
  if (!m) throw new Error("Mitschrift nicht gespeichert");
  stand.m = m;
  stand.inhalt = neu;
}

/**
 * Die Einträge, wie das Modell sie liest: jeder hinter seiner Marke wie [B2], nach Abschnitten. Bilder, Skizzen und
 * Einbettungen stehen als Platzhalter da, Formatierung fehlt (`mitPlatzhaltern`).
 */
function blockText(liste: Eintrag[], schreiben: Schreiber, gesperrt: boolean): string {
  const teile = ABSCHNITTE.map((a) => {
    const inhalt = liste.flatMap((e, i) => (e.abschnitt === a ? [`[B${String(i + 1)}]\n${schreiben(mitPlatzhaltern(e.bloecke).bloecke)}`] : []));
    return `Abschnitt "${a}":\n${inhalt.length === 0 ? "(leer)" : inhalt.join("\n\n")}`;
  });
  return `${gesperrt ? "Gesperrt\n" : ""}Mitschrift bisher:\n${teile.join("\n\n")}`;
}

/** Die ganze Mitschrift, wie der Zurück-Knopf sie wieder herstellt. */
const standDavor = ({ m, inhalt }: MitschriftStand) => ({ inhalt, anfaenge: m.anfaenge, angehaengt: m.angehaengt });

/** Pro Marke wie "B2" die ID des ersten Blocks ihres Eintrags. */
function marken(liste: Eintrag[]): Map<string, string> {
  return new Map(liste.flatMap((e, i) => (e.bloecke[0] ? [[`B${String(i + 1)}`, e.bloecke[0].id] as const] : [])));
}

const ohneKlammern = (marke: string) => marke.replace(/^\[|\]$/g, "");

/** Die Mitschrift der Session, wie die API sie zeigt. null: Die Session gibt es für die Person nicht. `schreibt`: Das Modell schreibt gerade. */
async function lesenIn(tx: AppDb, personId: string, sessionId: string, schreibt: boolean): Promise<Mitschrift | null> {
  // Ticket 198: Liegt die Session im Papierkorb und behielt die Person die Mitschrift, lässt diese sich weiter lesen.
  const stand = await standLesen(tx, personId, sessionId, { anlegen: true, sperren: false });
  if (!stand) return null;
  const { m, inhalt } = stand;
  const [p] = await tx.select({ sprache: person.sprache, automatisch: person.mitschriftAutomatisch }).from(person).where(eq(person.id, personId));
  const aenderungen = await tx
    .select({ anker: aenderung.anker, nachrichtId: aenderung.nachrichtId, vonHand: sql<boolean>`${aenderung.standVorher} IS NOT NULL` })
    .from(aenderung)
    .where(and(eq(aenderung.mitschriftId, m.id), eq(aenderung.rueckgaengig, false)))
    .orderBy(desc(aenderung.zeitpunkt), desc(aenderung.id));
  const schreiben = await schreiberLesen(tx, inhalt);
  const liste = eintraege(inhalt, new Set(m.anfaenge));
  const angehaengt = new Set(m.angehaengt);
  const da = new Set(inhalt.map((b) => b.id));
  return {
    notizId: stand.notizId,
    fassung: m.fassung,
    inhalt,
    gesperrt: m.gesperrt,
    automatisch: p?.automatisch ?? false,
    schreibt,
    bloecke: liste.map((e): MitschriftBlock => {
      const id = e.bloecke[0]?.id ?? "";
      return {
        id,
        blockIds: e.bloecke.map((b) => b.id),
        abschnitt: e.abschnitt,
        inhalt: schreiben(e.bloecke),
        angehaengt: e.bloecke.some((b) => angehaengt.has(b.id)),
      };
    }),
    markdown: alsMarkdown(liste, ABSCHNITT_NAMEN[p?.sprache ?? "de"], schreiben),
    nachrichtIds: [...new Set(aenderungen.flatMap((x) => (x.nachrichtId !== null && x.anker !== null && da.has(x.anker) ? [x.nachrichtId] : [])))],
    zurueckMoeglich: aenderungen.some((x) => x.anker !== null || x.vonHand),
    zuletztGeaendert: aenderungen.find((x) => x.anker !== null && da.has(x.anker))?.anker ?? null,
  };
}

type OrdnenGrund = "gesperrt" | "veraltet" | "ungueltig";

/** Schreibt in die Mitschriften. Jede Methode mit Session gibt null, wenn es die Session für die Person nicht gibt. */
export interface Mitschreiber {
  /** Die Mitschrift der Session. */
  lesen: (personId: string, sessionId: string) => Promise<Mitschrift | null>;
  /**
   * Bringt eine Antwort von Turny in die Mitschrift, oder nur `auswahl`, den Text, den die Person darin markiert hat.
   * "umformuliert": über das günstige Modell, wirft bei einem Fehler des Modells. "woertlich": Der Code hängt den Text
   * als neuen Block ans Ende, ohne Modell.
   */
  eintragen: (personId: string, sessionId: string, nachrichtId: string, weg?: MitschriftWeg, auswahl?: string) => Promise<Mitschrift | null>;
  /**
   * Ticket 263: bringt Text in die Mitschrift, den die Person ausserhalb einer Antwort von Turny angestrichen hat, etwa
   * im PDF, in einer Notiz oder in ihrer eigenen Nachricht. Die zwei Wege wie bei `eintragen`. `quelle` steht als
   * Fundstelle hinter dem Text, wenn sie ein Dokument nennt.
   */
  textEintragen: (personId: string, sessionId: string, text: string, weg?: MitschriftWeg, quelle?: ZitatQuelle) => Promise<Mitschrift | null>;
  /**
   * Der Hook nach einer festgehaltenen Bewertung. Bei eingeschaltetem "Automatisch" und passendem Stand schreibt das
   * günstige Modell die Konzepte des Versuchs hinein. Läuft im Hintergrund und wirft nie.
   */
  nachBewertung: (personId: string, sessionId: string, versuchId: string) => void;
  /**
   * "Neu ordnen", Ticket 201: Das günstige Modell verschiebt die gewählten Einträge oder schreibt den gewählten Text neu.
   * Der ganze Lauf ist eine Änderung. "gesperrt", "veraltet" (die Fassung stimmt nicht mehr) und "ungueltig" (die Auswahl
   * trifft keinen Text) ändern nichts. Wirft bei einem Fehler des Modells.
   */
  neuOrdnen: (personId: string, sessionId: string, wahl: MitschriftOrdnen) => Promise<NeuGeordnet | OrdnenGrund | null>;
  /** Ob für die Session gerade geschrieben wird. */
  schreibt: (sessionId: string) => boolean;
  /** Wartet, bis alles geschrieben ist, was für diese Session läuft. Für Tests und das Herunterfahren. */
  fertig: (sessionId: string) => Promise<void>;
}

/** Baut den Mitschreiber. Alles, was in eine Mitschrift schreibt, läuft pro Session nacheinander. */
export function mitschreiberErstellen({ db, guenstig }: { db: Datenbank; guenstig: Gateway }): Mitschreiber {
  /** Pro Session das zuletzt angestellte Schreiben. Fehlt der Eintrag, schreibt gerade nichts. */
  const laufend = new Map<string, Promise<unknown>>();

  function nacheinander<T>(sessionId: string, arbeit: () => Promise<T>): Promise<T> {
    const davor = laufend.get(sessionId) ?? Promise.resolve();
    const diese = davor.then(arbeit, arbeit);
    const ende = diese.catch(() => undefined);
    laufend.set(sessionId, ende);
    void ende.then(() => {
      if (laufend.get(sessionId) === ende) laufend.delete(sessionId);
    });
    return diese;
  }

  const lesen = (personId: string, sessionId: string) => alsPerson(db, personId, (tx) => lesenIn(tx, personId, sessionId, laufend.has(sessionId)));

  /** Lässt das günstige Modell `neues` einarbeiten und hält jede Änderung fest. */
  async function schreiben(personId: string, sessionId: string, neues: Neues): Promise<void> {
    const vorher = await alsPerson(db, personId, async (tx) => {
      const [s] = await tx.select({ anweisungen: session.anweisungen }).from(session).where(eq(session.id, sessionId));
      const anweisungen = s?.anweisungen ?? {};
      const stand = await standLesen(tx, personId, sessionId, { anlegen: false, sperren: false });
      if (!stand) return { anweisungen, liste: [], text: blockText([], () => "", false) };
      const liste = eintraege(stand.inhalt, new Set(stand.m.anfaenge));
      return { anweisungen, liste, text: blockText(liste, await schreiberLesen(tx, stand.inhalt), stand.m.gesperrt) };
    });
    // Ticket 602: Ein SVG setzt der Code ein, das Modell bestimmt nur seine Stelle.
    const diagramme = svgHerausnehmen(neues.text);
    const antwort = await guenstig.geformt(
      {
        personId,
        sessionId,
        zweck: "mitschrift",
        regeln: mitschriftRegeln(vorher.anweisungen),
        form: MITSCHRIFT_FORM,
        rahmen: "",
        verlauf: [{ rolle: "person", text: `${vorher.text}\n\nNeu:\n${diagramme.text}` }],
      },
      antwortSchema,
    );
    const vergessen = fehlendePlatzhalter(diagramme.platzhalter.keys(), antwort.bloecke.map((b) => b.inhalt));
    if (vergessen.length > 0) {
      const letzter = antwort.bloecke.at(-1);
      if (letzter) letzter.inhalt = [letzter.inhalt, ...vergessen].join("\n\n");
      else antwort.bloecke.push({ abschnitt: "fakten", inhalt: vergessen.join("\n\n") });
    }
    const marke = marken(vorher.liste);
    await alsPerson(db, personId, async (tx) => {
      const stand = await standLesen(tx, personId, sessionId, { anlegen: true, sperren: true });
      if (!stand) throw new Error("Mitschrift nicht angelegt");
      const { m } = stand;
      const schreiben = await schreiberLesen(tx, stand.inhalt);
      let inhalt = stand.inhalt;
      const anfaenge = new Set(m.anfaenge);
      const angehaengt = new Set(m.angehaengt);
      let geaendert = false;
      for (const b of antwort.bloecke) {
        const anker = b.ersetzt === undefined ? undefined : marke.get(ohneKlammern(b.ersetzt));
        const ersetzt = anker === undefined ? undefined : eintraege(inhalt, anfaenge).find((e) => e.bloecke[0]?.id === anker);
        if (b.ersetzt !== undefined && (!ersetzt || m.gesperrt)) {
          // Gesperrt: Das System ändert nichts am Bestehenden (03-lernablauf.md). Eine unbekannte Marke ist kein Eintrag.
          console.warn(`Mitschrift: Änderung an ${b.ersetzt} verworfen, ${m.gesperrt ? "die Mitschrift ist gesperrt" : "die Marke gibt es nicht"}.`);
          continue;
        }
        // Ticket 204: Bilder, Skizzen und Einbettungen kommen unverändert zurück, an die Stelle ihres Platzhalters.
        const platzhalter = ersetzt ? mitPlatzhaltern(ersetzt.bloecke).platzhalter : new Map<string, NotizBlock>();
        for (const [name, d] of diagramme.platzhalter) {
          if (fehlendePlatzhalter([name], [b.inhalt]).length > 0) continue;
          platzhalter.set(name, d);
          diagramme.platzhalter.delete(name);
        }
        const neu = platzhalterEinsetzen(ausMarkdown(platzhalterFreistellen(b.inhalt)), platzhalter);
        const [erster] = neu;
        if (!erster) continue;
        const nachher = schreiben(neu);
        if (ersetzt) {
          const davor = schreiben(ersetzt.bloecke);
          if (davor === nachher) continue;
          const stelle = inhalt.findIndex((x) => x.id === anker);
          inhalt = ersetzen(inhalt, stelle, ersetzt.bloecke.length, neu);
          await tx.insert(aenderung).values({
            personId,
            mitschriftId: m.id,
            anker: erster.id,
            bloeckeVorher: ersetzt.bloecke,
            bloeckeNachher: neu,
            vorher: davor,
            nachher,
            nachrichtId: neues.nachrichtId ?? null,
          });
        } else {
          inhalt = amEndeVon(inhalt, b.abschnitt ?? "fakten", neu);
          if (m.gesperrt) for (const x of neu) angehaengt.add(x.id);
          await tx.insert(aenderung).values({
            personId,
            mitschriftId: m.id,
            anker: erster.id,
            bloeckeNachher: neu,
            vorher: null,
            nachher,
            nachrichtId: neues.nachrichtId ?? null,
          });
        }
        anfaenge.add(erster.id);
        geaendert = true;
      }
      if (geaendert) await speichern(tx, stand, inhalt, { anfaenge, angehaengt });
    });
  }

  /**
   * Hängt `neues` unverändert als neuen Eintrag ans Ende der Mitschrift, also ans Ende des letzten Abschnitts "fakten".
   * Das geht auch gesperrt, denn Bestehendes bleibt, wie es ist. Die Änderung lässt sich rückgängig machen.
   */
  async function anhaengen(personId: string, sessionId: string, neues: Neues): Promise<void> {
    await alsPerson(db, personId, async (tx) => {
      const stand = await standLesen(tx, personId, sessionId, { anlegen: true, sperren: true });
      if (!stand) throw new Error("Mitschrift nicht angelegt");
      const neu = ausMarkdown(neues.text);
      const [erster] = neu;
      if (!erster) return;
      const { m } = stand;
      await tx.insert(aenderung).values({
        personId,
        mitschriftId: m.id,
        anker: erster.id,
        bloeckeNachher: neu,
        vorher: null,
        nachher: neues.text,
        nachrichtId: neues.nachrichtId ?? null,
      });
      await speichern(tx, stand, amEndeVon(stand.inhalt, "fakten", neu), {
        anfaenge: [...m.anfaenge, erster.id],
        angehaengt: m.gesperrt ? [...m.angehaengt, ...neu.map((x) => x.id)] : m.angehaengt,
      });
    });
  }

  async function ordnen(personId: string, sessionId: string, { art, fassung, auswahl, anweisung: text }: MitschriftOrdnen): Promise<NeuGeordnet | OrdnenGrund | null> {
    const vorher = await alsPerson(db, personId, async (tx) => {
      const [s] = await tx.select({ anweisungen: session.anweisungen }).from(session).where(eq(session.id, sessionId));
      if (!s) return null;
      const stand = await standLesen(tx, personId, sessionId, { anlegen: true, sperren: false });
      if (!stand) return null;
      if (stand.m.gesperrt) return "gesperrt" as const;
      if (stand.m.fassung !== fassung) return "veraltet" as const;
      return { anweisungen: s.anweisungen, inhalt: stand.inhalt, anfaenge: new Set(stand.m.anfaenge), schreiben: await schreiberLesen(tx, stand.inhalt) };
    });
    if (vorher === null || typeof vorher === "string") return vorher;
    const { inhalt, anfaenge, schreiben } = vorher;
    const rahmen = { personId, sessionId, rahmen: "" };
    let neu: { inhalt: NotizBlock[]; anfaenge: string[]; verschoben: number; erster: string | null } | null = null;
    if (art === "gruppieren") {
      const liste = eintraege(inhalt, anfaenge);
      const gewaehlt = eintraegeGewaehlt(liste, auswahl);
      // Mit einem einzigen Eintrag gibt es nichts zu ordnen.
      if (liste.length > 1 && gewaehlt.length > 0) {
        const marke = marken(liste);
        const antwort = await guenstig.geformt(
          {
            ...rahmen,
            zweck: "neu_gruppieren",
            regeln: REGELN_NEU_GRUPPIEREN,
            form: NEU_GRUPPIEREN_FORM,
            verlauf: [
              {
                rolle: "person",
                text: gruppierAuftrag(blockText(liste, schreiben, false), gewaehlt.map((e) => `B${String(liste.indexOf(e) + 1)}`), text),
              },
            ],
          },
          gruppierSchema,
        );
        const ids = (namen: string[]) => namen.flatMap((x) => marke.get(ohneKlammern(x)) ?? []);
        neu = gruppiert(inhalt, anfaenge, new Set(gewaehlt.map((e) => e.bloecke[0]?.id ?? "")), {
          faehigkeiten: ids(antwort.faehigkeiten),
          konzepte: ids(antwort.konzepte),
          fakten: ids(antwort.fakten),
        });
      }
    } else {
      const liste = stuecke(inhalt, anfaenge, auswahl);
      if (liste.length === 0) return "ungueltig";
      const antwort = await guenstig.geformt(
        {
          ...rahmen,
          zweck: "neu_schreiben",
          regeln: regelnNeuSchreiben(vorher.anweisungen),
          form: NEU_SCHREIBEN_FORM,
          verlauf: [{ rolle: "person", text: schreibAuftrag(stueckText(inhalt, liste, schreiben), text) }],
        },
        schreibSchema(liste, fundstellen(gewaehlterText(inhalt, liste, schreiben))),
      );
      neu = { ...neuGeschrieben(inhalt, anfaenge, liste, antwort), verschoben: 0 };
    }
    const ergebnis = neu;
    return alsPerson(db, personId, async (tx) => {
      if (ergebnis && ergebnis.erster !== null) {
        const stand = await standLesen(tx, personId, sessionId, { anlegen: false, sperren: true });
        if (!stand) return null;
        if (stand.m.gesperrt) return "gesperrt" as const;
        if (stand.m.fassung !== fassung) return "veraltet" as const;
        // Der Zurück-Knopf stellt die ganze Mitschrift davor wieder her, wie nach einer Änderung von Hand.
        await tx.insert(aenderung).values({ personId, mitschriftId: stand.m.id, anker: ergebnis.erster, nachher: "", standVorher: standDavor(stand) });
        await speichern(tx, stand, ergebnis.inhalt, { anfaenge: ergebnis.anfaenge });
      }
      const m = await lesenIn(tx, personId, sessionId, false);
      return m ? { mitschrift: m, verschoben: ergebnis?.verschoben ?? 0 } : null;
    });
  }

  /** Was der Hook nach einer Bewertung einarbeitet: Frage und Bewertungspunkte, nach Konzept. null: nichts. */
  async function nachBewertungLesen(personId: string, sessionId: string, versuchId: string): Promise<string | null> {
    return alsPerson(db, personId, async (tx) => {
      const [p] = await tx.select({ automatisch: person.mitschriftAutomatisch }).from(person).where(eq(person.id, personId));
      if (!p?.automatisch) return null;
      const [v] = await tx
        .select({ frage: versuch.frage, stand: versuch.standDanach, abgeschlossen: versuch.abgeschlossen })
        .from(versuch)
        .where(and(eq(versuch.id, versuchId), eq(versuch.sessionId, sessionId)));
      if (!v?.abgeschlossen || v.stand === null || !KOMMT_HINEIN.includes(v.stand)) return null;
      const punkte = await tx
        .select({ wortlaut: bewertungspunkt.wortlaut, dokumentId: bewertungspunkt.dokumentId, seite: bewertungspunkt.seite, zeitmarke: bewertungspunkt.zeitmarke, konzept: konzept.name })
        .from(bewertungspunkt)
        .innerJoin(konzept, eq(konzept.id, bewertungspunkt.konzeptId))
        .where(and(eq(bewertungspunkt.versuchId, versuchId), isNotNull(bewertungspunkt.konzeptId)))
        .orderBy(asc(bewertungspunkt.nr));
      if (punkte.length === 0) return null;
      const dokumente = await dokumenteLesen(tx, sessionId);
      const stelle = (p: (typeof punkte)[number]) => {
        const name = dokumente.find((d) => d.id === p.dokumentId)?.dateiname;
        if (!name) return "";
        return p.seite !== null ? ` [${name} S. ${String(p.seite)}]` : p.zeitmarke ? ` [${name} ${p.zeitmarke}]` : "";
      };
      const namen = [...new Set(punkte.map((p) => p.konzept))];
      const konzepte = namen.map((n) => `Konzept "${n}":\n${punkte.filter((p) => p.konzept === n).map((p) => `- ${p.wortlaut}${stelle(p)}`).join("\n")}`);
      return `Die Person hat diese Frage beantwortet und kann die Konzepte jetzt wiedergeben.\nFrage: ${v.frage}\n\n${konzepte.join("\n\n")}`;
    });
  }

  return {
    lesen,
    async eintragen(personId, sessionId, nachrichtId, weg = "umformuliert", auswahl) {
      const gelesen = await alsPerson(db, personId, async (tx) => {
        const [n] = await tx
          .select({ text: nachricht.text })
          .from(nachricht)
          .where(and(eq(nachricht.id, nachrichtId), eq(nachricht.sessionId, sessionId), eq(nachricht.rolle, "turny")));
        return n ? { text: auswahl ?? antwortAlsText(n.text, await dokumenteLesen(tx, sessionId)) } : null;
      });
      if (!gelesen || gelesen.text === "") return null;
      // Nur die ganze Antwort gilt danach als "In der Mitschrift". Nach einer Auswahl kann die Person weiter markieren.
      const neues: Neues = { text: gelesen.text, ...(auswahl === undefined ? { nachrichtId } : {}) };
      await nacheinander(sessionId, () => (weg === "woertlich" ? anhaengen(personId, sessionId, neues) : schreiben(personId, sessionId, neues)));
      return lesen(personId, sessionId);
    },
    async textEintragen(personId, sessionId, text, weg = "umformuliert", quelle) {
      const da = await alsPerson(db, personId, async (tx) => {
        const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, sessionId));
        return s !== undefined;
      });
      if (!da) return null;
      // Wie bei einer Antwort von Turny steht die Fundstelle im Dokument hinter dem Text, mit dem Namen der Datei.
      const stelle = quelle?.art === "dokument" && quelle.name ? ` [${quelle.name}${quelle.seite === undefined ? "" : ` S. ${String(quelle.seite)}`}]` : "";
      const neues: Neues = { text: `${text}${stelle}` };
      await nacheinander(sessionId, () => (weg === "woertlich" ? anhaengen(personId, sessionId, neues) : schreiben(personId, sessionId, neues)));
      return lesen(personId, sessionId);
    },
    nachBewertung(personId, sessionId, versuchId) {
      void nacheinander(sessionId, async () => {
        const text = await nachBewertungLesen(personId, sessionId, versuchId);
        if (text !== null) await schreiben(personId, sessionId, { text });
      }).catch((fehler: unknown) => {
        console.error("Mitschrift nach der Bewertung nicht nachgeführt:", fehler);
      });
    },
    neuOrdnen: (personId, sessionId, wahl) => nacheinander(sessionId, () => ordnen(personId, sessionId, wahl)),
    schreibt: (sessionId) => laufend.has(sessionId),
    async fertig(sessionId) {
      while (laufend.has(sessionId)) await laufend.get(sessionId);
    },
  };
}

class ZurueckFehler extends Error {
  constructor(readonly grund: "nicht_gefunden" | "geaendert") {
    super(grund);
  }
}

/** Nach so vielen Sekunden ohne Speichern beginnt, was die Person von Hand schreibt, eine neue Änderung. */
const PAUSE_VON_HAND_S = 10;

/**
 * Ticket 263: hält vor dem Speichern fest, wie die Mitschrift vor einer Änderung von Hand stand. Der Editor speichert
 * kurz nach jedem Tastendruck, darum bleibt Schreiben ohne Pause eine einzige Änderung.
 */
async function vonHandFesthalten(tx: AppDb, stand: MitschriftStand): Promise<void> {
  const { m } = stand;
  const [juengste] = await tx
    .select({
      id: aenderung.id,
      // `anker` trägt nur ein Lauf von "Neu ordnen" (Ticket 201). Was die Person danach schreibt, ist eine eigene Änderung.
      weiter: sql<boolean>`${aenderung.standVorher} IS NOT NULL AND ${aenderung.anker} IS NULL AND NOT ${aenderung.rueckgaengig} AND ${aenderung.zeitpunkt} > now() - make_interval(secs => ${PAUSE_VON_HAND_S})`,
    })
    .from(aenderung)
    .where(eq(aenderung.mitschriftId, m.id))
    .orderBy(desc(aenderung.zeitpunkt))
    .limit(1);
  if (juengste?.weiter) await tx.update(aenderung).set({ zeitpunkt: sql`now()` }).where(eq(aenderung.id, juengste.id));
  else await tx.insert(aenderung).values({ personId: m.personId, mitschriftId: m.id, nachher: "", standVorher: standDavor(stand) });
}

/**
 * Nimmt eine Änderung zurück und speichert. Nach einer Änderung von Hand und nach "Neu ordnen" steht die ganze Mitschrift wieder wie davor. Ein neuer Eintrag verschwindet, ein geänderter bekommt seine
 * Fassung davor zurück, ein verschobener seine Stelle. Gibt den Grund zurück, wenn es nicht geht, sonst null.
 */
async function zuruecknehmen(tx: AppDb, stand: MitschriftStand, a: typeof aenderung.$inferSelect): Promise<"nicht_gefunden" | "geaendert" | null> {
  const anfaenge = new Set(stand.m.anfaenge);
  if (a.standVorher !== null) {
    await speichern(tx, stand, a.standVorher.inhalt, a.standVorher);
  } else if (a.stelleVorher !== null) {
    // Ticket 137, nur noch bei Änderungen von vor Ticket 201: Der Eintrag kehrt an seine Stelle von vor "Neu gruppieren" zurück, die anderen rücken nach. Sein
    // Inhalt zählt hier nicht, eine Änderung von Hand bleibt.
    const liste = eintraege(stand.inhalt, anfaenge);
    const e = liste.find((x) => x.bloecke[0]?.id === a.anker);
    if (!e) return "geaendert";
    const abschnitt = liste.filter((x) => x.abschnitt === e.abschnitt && x !== e);
    abschnitt.splice(a.stelleVorher - 1, 0, e);
    await speichern(tx, stand, abschnittOrdnen(stand.inhalt, e.abschnitt, abschnitt.map((x) => x.bloecke[0]?.id ?? ""), anfaenge));
  } else {
    if (!a.bloeckeNachher) return "nicht_gefunden";
    const stelle = stelleUnveraendert(stand.inhalt, a.bloeckeNachher);
    if (stelle < 0) return "geaendert";
    const vorher = a.bloeckeVorher ?? [];
    if (vorher[0]) anfaenge.add(vorher[0].id);
    await speichern(tx, stand, ersetzen(stand.inhalt, stelle, a.bloeckeNachher.length, vorher), { anfaenge });
  }
  await tx.update(aenderung).set({ rueckgaengig: true }).where(eq(aenderung.id, a.id));
  return null;
}

/** Wege zur Mitschrift einer Session. */
export function mitschriftRouten({ db, mitschreiber }: { db: Datenbank; mitschreiber: Mitschreiber }) {
  const routen = new Hono<Angemeldet>();

  routen.get("/sessions/:id/mitschrift", async (c) => {
    const id = idAusPfad(c);
    const m = id ? await mitschreiber.lesen(c.var.personId, id) : null;
    if (!m) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Mitschrift>(m);
  });

  // Ticket 793: legt die Mitschrift allein in den Papierkorb, die Session bleibt.
  routen.delete("/mitschriften/:id", (c) => loeschenAntwort(c, db, "mitschrift"));

  // "In die Mitschrift" an einer Antwort von Turny, ganz oder mit markiertem Text. Schreibt das günstige Modell, wartet die Antwort darauf.
  routen.post("/sessions/:id/mitschrift/eintraege", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, inDieMitschriftSchema);
    try {
      const { nachrichtId, weg, auswahl, quelle } = eingabe;
      const m =
        nachrichtId !== undefined
          ? await mitschreiber.eintragen(c.var.personId, id, nachrichtId, weg, auswahl)
          : await mitschreiber.textEintragen(c.var.personId, id, auswahl ?? "", weg, quelle);
      if (!m) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      return c.json<Mitschrift>(m);
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler);
      return c.json<Fehler>({ code, grund }, status);
    }
  });

  // "Neu ordnen", Ticket 201. Wartet auf das günstige Modell. Gesperrt lehnt der Server ab, ebenso auf einer alten Fassung.
  routen.post("/sessions/:id/mitschrift/neu-ordnen", async (c) => {
    const id = idPflicht(c);
    const wahl = await eingabeLesen(c, mitschriftOrdnenSchema);
    try {
      const ergebnis = await mitschreiber.neuOrdnen(c.var.personId, id, wahl);
      if (!ergebnis) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      if (ergebnis === "gesperrt") return c.json<Fehler>({ code: "mitschrift_gesperrt" }, 409);
      if (ergebnis === "veraltet") return c.json<Fehler>({ code: "mitschrift_geaendert" }, 409);
      if (ergebnis === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
      return c.json<NeuGeordnet>(ergebnis);
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler);
      return c.json<Fehler>({ code, grund }, status);
    }
  });

  // Sperren und Bearbeiten. Ticket 204: Der Editor schickt den ganzen Inhalt mit der Fassung, auf der die Person schrieb.
  // Hat das System seither geschrieben, lehnt der Server mit 409 ab, statt Turnys Änderung zu überschreiben. Als
  // Markdown behalten die Einträge eines Abschnitts ihre Stelle: Der n-te Eintrag bleibt der n-te, nur sein Inhalt ändert
  // sich. Was über die Zahl der bisherigen hinausgeht, ist neu, was fehlt, gelöscht.
  routen.patch("/sessions/:id/mitschrift", async (c) => {
    const { personId } = c.var;
    const id = idPflicht(c);
    const { gesperrt, inhalt, fassung, markdown } = await eingabeLesen(c, mitschriftAendernSchema);
    const gelesen = markdown === undefined ? undefined : markdownLesen(markdown);
    if (gelesen === null) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const ergebnis = await mitschreiber.fertig(id).then(() =>
      alsPerson(db, personId, async (tx) => {
        const [s] = await tx.select({ id: session.id }).from(session).where(eq(session.id, id));
        if (!s) return null;
        const stand = await standLesen(tx, personId, id, { anlegen: true, sperren: true });
        if (!stand) return null;
        if (inhalt !== undefined && fassung !== stand.m.fassung) return "veraltet" as const;
        if (gesperrt !== undefined) await tx.update(mitschrift).set({ gesperrt }).where(eq(mitschrift.id, stand.m.id));
        if (inhalt !== undefined) {
          await vonHandFesthalten(tx, stand);
          await speichern(tx, stand, inhalt);
        }
        if (gelesen) {
          const bisher = eintraege(stand.inhalt, new Set(stand.m.anfaenge));
          const neu = ABSCHNITTE.flatMap((a) => {
            const alt = bisher.filter((e) => e.abschnitt === a);
            return gelesen.filter((e) => e.abschnitt === a).map((e, i) => ({ ...e, id: alt[i]?.bloecke[0]?.id }));
          });
          const umgesetzt = ausEintraegen(neu);
          await vonHandFesthalten(tx, stand);
          await speichern(tx, stand, umgesetzt.inhalt, { anfaenge: umgesetzt.anfaenge });
        }
        return lesenIn(tx, personId, id, mitschreiber.schreibt(id));
      }),
    );
    if (!ergebnis) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "veraltet") return c.json<Fehler>({ code: "mitschrift_geaendert" }, 409);
    return c.json<Mitschrift>(ergebnis);
  });

  // Ticket 263: der Zurück-Knopf der Mitschrift. Er nimmt die jüngste Änderung zurück, die noch gilt: ein Einfügen, ein
  // Einarbeiten durch das Modell, ein ganzes "Neu ordnen" oder was die Person von Hand schrieb. Was das System in
  // einem Zug schrieb, trägt denselben Zeitpunkt und geht zusammen zurück. Passt der Stand nicht zur Änderung, lehnt der
  // Code ab und ändert nichts. Das gibt es nur, wo die Person vor Ticket 263 von Hand schrieb, das hielt niemand fest.
  routen.post("/sessions/:id/mitschrift/zurueck", async (c) => {
    const { personId } = c.var;
    const id = idPflicht(c);
    await mitschreiber.fertig(id);
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const stand = await standLesen(tx, personId, id, { anlegen: false, sperren: true });
      if (!stand) return "nicht_gefunden" as const;
      const offen = and(
        eq(aenderung.mitschriftId, stand.m.id),
        eq(aenderung.rueckgaengig, false),
        or(isNotNull(aenderung.anker), isNotNull(aenderung.standVorher)),
      );
      const juengster = tx.select({ zeitpunkt: max(aenderung.zeitpunkt) }).from(aenderung).where(offen);
      // Verschiebungen nach der Stelle davor: In dieser Reihenfolge zurückgenommen, steht der Abschnitt wieder wie vorher.
      const zug = await tx
        .select()
        .from(aenderung)
        .where(and(offen, eq(aenderung.zeitpunkt, juengster)))
        .orderBy(asc(aenderung.stelleVorher));
      if (zug.length === 0) return "nicht_gefunden" as const;
      for (const a of zug) {
        const fehler = await zuruecknehmen(tx, stand, a);
        // Der Wurf nimmt zurück, was dieser Zug schon zurückgenommen hat.
        if (fehler) throw new ZurueckFehler(fehler);
      }
      return lesenIn(tx, personId, id, mitschreiber.schreibt(id));
    }).catch((fehler: unknown) => {
      if (fehler instanceof ZurueckFehler) return fehler.grund;
      throw fehler;
    });
    if (ergebnis === "nicht_gefunden" || ergebnis === null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    if (ergebnis === "geaendert") return c.json<Fehler>({ code: "mitschrift_geaendert" }, 409);
    return c.json<Mitschrift>(ergebnis);
  });

  return routen;
}
