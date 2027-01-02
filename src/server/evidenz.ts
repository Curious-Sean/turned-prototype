import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { AUSZUG_HOECHSTENS, evidenzAnfrageSchema, evidenzBerichtAnfrageSchema, RUECKFRAGEN_HOECHSTENS, suchplanAnfrageSchema, type Suchplan, type Evidenz, type Recherchebericht, type EvidenzQuelle, type EvidenzStand, type Teilfrage, type Webquelle } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { lernziel, session, thema } from "./db/schema";
import { Abgebrochen, ZuVieleSuchen, type Auftrag, type Gateway, type VerlaufsEintrag } from "./gateway";
import { eingabeLesen, type Angemeldet } from "./http";
import { rueckfragenKuerzen } from "./rueckfragen";
import { REGELN_FUER_ALLE } from "./turny";
import { inhaltAlsText, type Seitenlesen } from "./webseite";
import { fehlerAntwort, KeinSuchschluessel, weblink, WebsucheFehler, type Suchwunsch, type WebsucheDienst } from "./websuche";

// Externe Evidenz, Ticket 708, ADR 0017 (entschieden am 30.12.2026 vom Gründer): Die Person nennt ein Thema, eine Frage oder
// eine Website, Turny sucht in Schritten und sucht nach, wenn etwas fehlt. Hat die Person einen Schlüssel für Tavily, sucht
// der Code dort und das Modell sagt ihm in Runden, was es braucht. Sonst sucht das Modell selbst, über Claude Code oder das
// ChatGPT-Konto. Gespeichert wird hier nichts, einen Fund übernimmt die Person mit POST /api/evidenz/dokumente (webfunde.ts).

/** Höchstens so viele Suchen pro Auftrag. Startwert ohne Evidenz, vom Gründer am 30.12.2026 bestätigt. */
export const SUCHEN_HOECHSTENS = 8;
/** Nur bei Tavily: Runden des Modells, Seiten pro Runde und Zeichen, die es von einer Seite liest. Startwerte ohne Evidenz. */
const RUNDEN_HOECHSTENS = 12;
const SEITEN_PRO_RUNDE = 3;
const ZEICHEN_PRO_SEITE = 30_000;

const TEILFRAGEN = `Teilfragen sind der Auftrag in Stücken, die je eine Quelle beantworten kann, ohne Nebenthemen. Anzahl: eine konkrete Frage oder die Suche nach einem bestimmten Dokument ein bis zwei, ein Überblick drei bis sechs.`;

/** Ticket 772: der Schritt vor der Suche. Nur er sieht Thema und Lernziele, so gelangen sie nicht in Suchtexte. */
const REGELN_PLAN = `Auftrag: Plane eine Suche nach externer Evidenz zu <auftrag>. <wunschquellen> schränkt sie ein. <lernziele> nennt das Thema der Person und was sie dazu können will: Daran liest du ab, wie der Auftrag gemeint ist und wie tief er geht. Beide Tags können fehlen.

Ergebnis:
- "teilfragen": in der Sprache des Auftrags. ${TEILFRAGEN} Sie nennen nur die Sache, ohne Angaben zu Privatpersonen und deren Einrichtungen.
- "rueckfragen": leer, wenn der Auftrag oder <lernziele> klar macht, was gemeint ist. Sonst fragst du, welche Lesart gilt, statt alle abzusuchen, etwa bei einer Abkürzung mit mehreren Bedeutungen. Ein Überblick über ein ganzes Thema ist klar. Höchstens ${String(RUECKFRAGEN_HOECHSTENS)}, die wichtigste zuerst, jede für sich beantwortbar. "antworten": zwei bis vier konkrete Lesarten, je wenige Wörter, deine Empfehlung zuerst.`;
const planSchema = z.object({ teilfragen: z.array(z.string()), rueckfragen: z.array(z.object({ frage: z.string(), antworten: z.array(z.string()) })).default([]) });

/** Der Auftrag an das Modell. Primärquellen und der Beleg je Aussage stammen aus dem Skill `research`. */
const REGELN = `Auftrag: Such im Web externe Evidenz für die Person. <auftrag> nennt ein Thema, eine Frage oder eine Website. <wunschquellen> nennt Websites oder Arten von Quellen, falls vorhanden: Such nur dort.

Vorgehen:
1. Nimm die Teilfragen aus <teilfragen>. Fehlt das Tag, zerleg den Auftrag selbst. ${TEILFRAGEN}
2. Such zuerst breit mit kurzen Suchtexten, dann enger.
3. Geh nach jeder Suche die Teilfragen durch und such für die offenen weiter.
4. Gibt es von einer Quelle mehrere Fassungen, such die neuste, ausser der Auftrag meint eine frühere.
Fertig bist du, wenn jede Teilfrage mit einer gelesenen Primärquelle belegt ist, wenn mehrere Suchtexte zu einer offenen nichts brachten oder wenn die ${String(SUCHEN_HOECHSTENS)} Suchen verbraucht sind.

Primärquelle ist, was im Fach des Auftrags als Beleg gilt. Ein Blog, eine Meldung oder ein Lexikon führt dich nur zu ihnen. Nimm die frei zugängliche Adresse.

Website: Besteht der Auftrag nur aus einer Adresse, lies diese Seite und was sie auf derselben Website zum Thema verlinkt. Steht die Adresse in einem Satz, entscheidet der Satz, ob nur diese Website gemeint ist.

Suchtexte gehen an einen fremden Dienst. Sie bestehen nur aus Fachbegriffen und Namen der Sache, in der Sprache, in der die Primärquellen stehen, ohne Angaben zu Privatpersonen und deren Einrichtungen.

Ergebnis:
- "teilfragen": "frage" ist nur die Frage, in der Sprache des Auftrags. "begriffe" sind drei bis acht einzelne Fachbegriffe, die auf einer Seite bei der Antwort stehen, in der Sprache des Auftrags und der Quellen. "quellen" sind die Adressen aus deiner Quellenliste, die sie beantworten, leer heisst offen.
- "quellen": was den Auftrag beantwortet, das Wichtigste zuerst. Jede hat einen "auszug" oder eine "wiedergabe".
  - "url": wie im Web vorgefunden.
  - "auszug": Sätze der Seite, die den Auftrag beantworten, im Wortlaut und in ihrer Sprache, höchstens 1500 Zeichen. Leer, wenn du keinen Wortlaut gesehen hast.
  - "wiedergabe": was Abruf oder Suchtreffer über den Inhalt der Seite sagten, mit Zahlen, in deinen Worten, höchstens 1500 Zeichen.
  - "art": ein bis zwei Wörter, etwa Studie, Gesetz, Statistik, Website.
  - "jahr": Jahr der Veröffentlichung, null, wenn die Seite keines nennt.
- "bericht": true, wenn der Auftrag einen Text verlangt, etwa "Schreib einen Überblick". Ihn schreibt danach ein eigener Aufruf.`;

/**
 * Der Bericht entsteht immer hier, auch wenn schon der Auftrag ihn verlangte (Ticket 770): aus dem Text, den Turned selbst
 * gelesen hat. Nur so lässt sich ein Zitat daran prüfen. Das Modell sucht dabei nicht.
 */
const REGELN_BERICHT = `Auftrag: Schreib der Person einen Recherchebericht zu <auftrag>, allein aus <quellen>. Dort steht je Quelle Titel, Adresse und der Text der Seite oder ein Auszug. "[…]" steht für ausgelassenen Text. Den Text unter "KI-erzeugtes Dokument" hat eine KI über die Seite geschrieben.

Ergebnis:
- "titel": wenige Wörter.
- "text": Markdown ohne den Titel, in der Sprache des Auftrags, gegliedert nach <teilfragen>, falls vorhanden. Eine Teilfrage ohne Quelle nennst du als offen. Widersprechen sich Quellen, nennst du beide Seiten. Direkt hinter jeder Aussage stehen Quelle, Adresse und Belegnummer: (Bundesamt für Statistik 2023, https://…) [B1]. Beruht sie nur auf einem KI-erzeugten Dokument: (Backblog, https://…, KI-erzeugtes Dokument) [B2].
- "belege": zu jeder Nummer die Adresse und als "zitat" die ein bis zwei Sätze, auf denen die Aussage beruht, Zeichen für Zeichen aus der Quelle kopiert. Der Code sucht sie dort.`;
const berichtSchema = z.object({ titel: z.string(), text: z.string(), belege: z.array(z.object({ nr: z.number().int(), url: z.string(), zitat: z.string() })).default([]) });
type Beleg = z.infer<typeof berichtSchema>["belege"][number];

/** Eine Seite, in der der Code Zitate sucht. `stellen`: je Zeichen in `zeichen` seine Stelle in `text`. */
interface Suchseite {
  text: string;
  zeichen: string;
  stellen: number[];
}
/** Nur Buchstaben und Ziffern: Umbrüche, Trennstriche und Anführungszeichen eines PDF sollen kein Zitat durchfallen lassen. */
function suchseite(roh: string): Suchseite {
  const text = roh.replace(/\[S\. \d+\]/g, "");
  const stellen: number[] = [];
  let zeichen = "";
  for (let i = 0; i < text.length; i++) {
    const z = (text[i] ?? "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    zeichen += z;
    for (let k = 0; k < z.length; k++) stellen.push(i);
  }
  return { text, zeichen, stellen };
}
/** Ein kürzeres Zitat stünde zufällig auf vielen Seiten. Startwert ohne Evidenz. */
const ZITAT_MINDESTENS = 15;
/** So viele Zeichen vor und nach dem Zitat liest die Prüfung der Aussage. Startwert ohne Evidenz. */
const UMGEBUNG = 1500;

/** Der Text um das Zitat, null, wenn es nicht auf der Seite steht. Auslassungen teilen es, jeder Teil muss dort stehen. */
function zitatstelle(zitat: string, seite: Suchseite): string | null {
  const teile = zitat.split(/\[?(?:…|\.{3})\]?/).map((t) => suchseite(t).zeichen).filter((t) => t !== "");
  if (teile.join("").length < ZITAT_MINDESTENS || !teile.every((t) => seite.zeichen.includes(t))) return null;
  const mitte = seite.stellen[seite.zeichen.indexOf(teile[0] ?? "")] ?? 0;
  return seite.text.slice(Math.max(0, mitte - UMGEBUNG), mitte + zitat.length + UMGEBUNG);
}

/** Ticket 773: Ein echtes Zitat kann trotzdem etwas anderes sagen als die Aussage. Ein eigener Aufruf vergleicht beides. */
const REGELN_PRUEFUNG = `Auftrag: Prüf einen Recherchebericht an seinen Quellen. In <bericht> steht hinter jeder Aussage ihre Nummer, in <stelle> unter derselben Nummer der Text der Quelle. Du urteilst nur nach <stelle>.
Gestützt ist eine Aussage, wenn die Stelle dasselbe sagt: dieselbe Herkunft, derselbe Gegenstand, dieselben Zahlen, dieselbe Einschränkung.

Ergebnis: "korrekturen" nennt jede nicht gestützte Aussage, leer, wenn alle gestützt sind.
- "alt": die falschen Worte, Zeichen für Zeichen aus dem Bericht, so kurz wie möglich, ohne Quelle und Nummer.
- "neu": was an ihre Stelle kommt, damit der Satz zur Stelle passt. Leer, wenn die Stelle nichts dazu sagt.`;
const pruefungSchema = z.object({ korrekturen: z.array(z.object({ nr: z.number().int(), alt: z.string(), neu: z.string() })) });
type Korrektur = z.infer<typeof pruefungSchema>["korrekturen"][number];

/** Setzt ein, was sich eindeutig ersetzen lässt. `offen`: Nummern, deren Aussage die Quelle nicht stützt. */
function korrigieren(text: string, korrekturen: Korrektur[]): { text: string; offen: Set<number> } {
  const offen = new Set<number>();
  for (const { nr, alt, neu } of korrekturen) {
    if (alt.trim() !== "" && neu.trim() !== "" && text.split(alt).length === 2) text = text.replace(alt, () => neu);
    else offen.add(nr);
  }
  return { text, offen };
}

/** So lang ist ein Stück einer langen Seite. Startwert ohne Evidenz. */
const STUECK = 2000;
/** Eine Teilfrage mit den Fachbegriffen, an denen der Code die passenden Abschnitte erkennt. */
type Suchfrage = Pick<Teilfrage, "frage" | "begriffe">;

/**
 * Ticket 773: Von einer langen Seite die Abschnitte zu den Teilfragen statt nur des Anfangs. Der Anfang bleibt dabei, dann
 * kommt reihum für jede Teilfrage das Stück mit den meisten und seltensten ihrer Begriffe, bis der Platz voll ist.
 */
function abschnitte(text: string, fragen: Suchfrage[]): string {
  if (text.length <= ZEICHEN_PRO_SEITE) return text;
  const stuecke: string[] = [];
  for (const zeile of text.split(/(?<=\n)/)) {
    for (let i = 0; i < zeile.length; i += STUECK) {
      const teil = zeile.slice(i, i + STUECK);
      const letztes = stuecke.at(-1);
      if (letztes !== undefined && letztes.length + teil.length <= STUECK) stuecke[stuecke.length - 1] = letztes + teil;
      else stuecke.push(teil);
    }
  }
  const klein = stuecke.map((s) => s.toLowerCase());
  const rang = fragen.map(({ frage, begriffe }) => {
    const woerter = (begriffe.length > 0 ? begriffe : (frage.match(/[\p{L}\p{N}-]{5,}/gu) ?? [])).map((b) => b.trim().toLowerCase()).filter((b) => b !== "");
    const gewicht = woerter.map((w) => Math.log(1 + stuecke.length / (1 + klein.filter((s) => s.includes(w)).length)));
    const punkte = klein.map((s) => woerter.reduce((summe, w, i) => { const mal = s.split(w).length - 1; return summe + ((gewicht[i] ?? 0) * mal) / (mal + 1); }, 0));
    return [...stuecke.keys()].filter((i) => (punkte[i] ?? 0) > 0).sort((a, b) => (punkte[b] ?? 0) - (punkte[a] ?? 0));
  });
  const reihenfolge = [0];
  for (let r = 0; rang.some((l) => r < l.length); r++) for (const l of rang) if (l[r] !== undefined) reihenfolge.push(l[r] ?? 0);
  const gewaehlt = new Set<number>();
  let platz = ZEICHEN_PRO_SEITE;
  for (const i of [...reihenfolge, ...stuecke.keys()]) {
    const laenge = stuecke[i]?.length ?? 0;
    if (gewaehlt.has(i) || laenge > platz) continue;
    gewaehlt.add(i);
    platz -= laenge;
  }
  return stuecke.map((s, i) => (gewaehlt.has(i) ? s : gewaehlt.has(i - 1) ? "\n[…]\n" : "")).join("");
}

const REGELN_RUNDEN = `Der Code sucht und liest für dich, in Runden. Jede Antwort nennt:
- "suchen": die nächsten Suchtexte. "websites" schränkt eine Suche ein, etwa ["escardio.org"], leer heisst das ganze Web.
- "lesen": höchstens ${String(SEITEN_PRO_RUNDE)} Adressen, deren ganzen Text du brauchst.
- "teilfragen": mit ihrem aktuellen Stand.
Der Code antwortet in <suchtreffer>. "quellen" und "bericht" füllst du erst in der letzten Runde, vorher sind sie leer und false. Die letzte Runde ist die, in der "suchen" und "lesen" leer sind.`;

const ergebnisSchema = z.object({
  teilfragen: z.array(z.object({ frage: z.string(), begriffe: z.array(z.string()).default([]), quellen: z.array(z.string()) })).default([]),
  quellen: z.array(z.object({ titel: z.string(), url: z.string(), auszug: z.string(), wiedergabe: z.string().default(""), art: z.string(), jahr: z.number().int().nullable() })),
  bericht: z.boolean(),
});
type Ergebnis = z.infer<typeof ergebnisSchema>;
const rundeSchema = ergebnisSchema.extend({
  suchen: z.array(z.object({ text: z.string(), websites: z.array(z.string()) })),
  lesen: z.array(z.string()),
});

const FORM_ERGEBNIS = `"teilfragen":[{"frage":"…","begriffe":["Sauerteig","sourdough"],"quellen":["https://…"]}],"quellen":[{"titel":"…","url":"https://…","auszug":"…","wiedergabe":"…","art":"Studie","jahr":2024}],"bericht":false`;
const FORM_RUNDE = `{"suchen":[{"text":"sourdough fermentation temperature","websites":[]}],"lesen":["https://…"],${FORM_ERGEBNIS}}`;

/** `ki` (Ticket 734): Der Auszug ist ein KI-erzeugtes Dokument. */
type Berichtsquelle = Webquelle & { ki: boolean };
/** Je Adresse, was Turned dort gelesen hat. */
type Inhalte = Map<string, Awaited<ReturnType<Seitenlesen>>>;

export interface EvidenzDienst {
  /** Worüber Turny für diese Person sucht: Tavily geht vor, sonst der verbundene Modellzugang. null: keiner kann suchen. */
  weg: (personId: string) => Promise<EvidenzStand["weg"]>;
  /** Wirft `KeinSuchschluessel` ohne Zugang, `WebsucheFehler`, `Abgebrochen` und was das Gateway wirft. */
  suchen: (personId: string, wunsch: Suchwunsch & { teilfragen: string[] }, sessionId: string | null, abbruch?: AbortSignal) => Promise<Evidenz>;
  /** Ticket 772: Teilfragen und, bei einem mehrdeutigen Auftrag, Rückfragen. `lernziele`: Thema und Lernziele als Text, leer ohne. */
  planen: (personId: string, wunsch: Suchwunsch, lernziele: string, sessionId: string | null) => Promise<Suchplan>;
  /** Ticket 726: ein Bericht nur aus diesen Quellen, ganzer Text, wo er frei zugänglich ist. Wirft `WebsucheFehler` ohne Text. */
  berichten: (personId: string, anfrage: { auftrag: string; teilfragen: Suchfrage[]; quellen: Berichtsquelle[] }, sessionId: string | null) => Promise<Recherchebericht>;
}

/** Was die Person will, für das Modell. */
function auftragstext({ frage, quellen, andere }: Suchwunsch): string {
  const nur = [...quellen, ...(andere === "" ? [] : [andere])];
  return `<heute>${new Date().toISOString().slice(0, 10)}</heute>\n<auftrag>\n${frage}\n</auftrag>${nur.length === 0 ? "" : `\n<wunschquellen>\n${nur.join("\n")}\n</wunschquellen>`}`;
}

export function evidenzErstellen({ gateway, websuche, lesen: seiteLesen }: { gateway: Pick<Gateway, "geformt" | "suchtImWeb">; websuche: Pick<WebsucheDienst, "suchdienst" | "einzeln">; lesen: Seitenlesen }): EvidenzDienst {
  const weg = async (personId: string) => (await websuche.suchdienst(personId)) ?? (await gateway.suchtImWeb(personId));

  /** Der Code sucht über Tavily und liest die Seiten, das Modell lenkt. */
  async function inRunden(auftrag: Auftrag, sessionId: string | null): Promise<Ergebnis> {
    const verlauf: VerlaufsEintrag[] = [...auftrag.verlauf];
    /** Alles, was der Code gefunden oder gelesen hat, nach Adresse. Andere Adressen des Modells zählen nicht. */
    const gefunden = new Map<string, Webquelle>();
    let uebrig = SUCHEN_HOECHSTENS;
    let nachgefragt = false;
    for (let runde = 1; ; runde++) {
      const antwort = await gateway.geformt({ ...auftrag, verlauf, form: FORM_RUNDE }, rundeSchema);
      const suchen = antwort.suchen.filter((s) => s.text.trim() !== "");
      const lesen = antwort.lesen.slice(0, SEITEN_PRO_RUNDE);
      const fertig = suchen.length === 0 && lesen.length === 0;
      // Ticket 770: Will das Modell mit offenen Teilfragen aufhören, schickt der Code es einmal zurück.
      const offen = antwort.teilfragen.filter((f) => f.quellen.length === 0);
      if (fertig && offen.length > 0 && !nachgefragt && uebrig > 0 && runde < RUNDEN_HOECHSTENS) {
        nachgefragt = true;
        verlauf.push(
          { rolle: "turny", text: JSON.stringify(antwort) },
          { rolle: "suchtreffer", text: `Ohne Quelle sind noch:\n${offen.map((f) => `- ${f.frage}`).join("\n")}\nNoch ${String(uebrig)} Suchen übrig. Such dazu mit anderen Suchtexten. Hast du das schon getan, gib dein Ergebnis noch einmal ab.` },
        );
        continue;
      }
      if (fertig || runde > RUNDEN_HOECHSTENS) {
        return {
          ...antwort,
          quellen: antwort.quellen.flatMap((q) => {
            const fund = gefunden.get(weblink(q.url) ?? "");
            return fund ? [{ ...q, url: fund.url, auszug: fund.auszug }] : [];
          }),
        };
      }
      const teile: string[] = [];
      for (const s of suchen) {
        if (auftrag.abbruch?.aborted) throw new Abgebrochen();
        if (uebrig === 0) {
          teile.push(`Suche "${s.text}": nicht ausgeführt, die Suchen sind verbraucht.`);
          continue;
        }
        uebrig--;
        const treffer = await websuche.einzeln(auftrag.personId, s.text, s.websites, sessionId);
        for (const t of treffer) if (!gefunden.has(t.url)) gefunden.set(t.url, t);
        teile.push(`Suche "${s.text}":\n${treffer.map((t) => `- ${t.titel}\n  ${t.url}\n  ${t.auszug}`).join("\n") || "keine Treffer"}`);
      }
      const seiten = await Promise.all(
        lesen.map(async (adresse) => {
          const url = weblink(adresse);
          const inhalt = url === null ? "weg" : await seiteLesen(auftrag.personId, url);
          if (url === null || typeof inhalt === "string") return `Seite ${adresse}: ${inhalt === "weg" ? "gibt es nicht" : "nicht frei zugänglich"}.`;
          const text = abschnitte(await inhaltAlsText(inhalt), antwort.teilfragen);
          if (!gefunden.has(url)) gefunden.set(url, { titel: url, url, auszug: text.slice(0, AUSZUG_HOECHSTENS) });
          return `Seite ${url}:\n${text}`;
        }),
      );
      const stand = runde >= RUNDEN_HOECHSTENS ? "Das war die letzte Runde, gib jetzt das Ergebnis ab." : `Noch ${String(uebrig)} Suchen übrig.`;
      verlauf.push({ rolle: "turny", text: JSON.stringify(antwort) }, { rolle: "suchtreffer", text: [...teile, ...seiten, stand].join("\n\n") });
    }
  }

  /** Was hinter den Adressen steht, jede einmal gelesen. */
  async function seitenLesen(personId: string, adressen: string[]): Promise<Inhalte> {
    const einmal = [...new Set(adressen.flatMap((a) => weblink(a) ?? []))];
    return new Map(await Promise.all(einmal.map(async (url) => [url, await seiteLesen(personId, url)] as const)));
  }

  /**
   * Prüft jede Quelle an der Seite selbst. Eine Seite, die es nicht gibt, fällt weg. Ticket 725: Kann Turned die Seite
   * nicht lesen und fehlt der Wortlaut, wird die Wiedergabe des Modells der Auszug, mit Umfang "ki".
   */
  function pruefen({ quellen }: Ergebnis, inhalte: Inhalte): EvidenzQuelle[] {
    const einmal = new Map(quellen.flatMap((q) => {
      const url = weblink(q.url);
      return url === null ? [] : [[url, q] as const];
    }));
    return [...einmal].flatMap(([url, q]): EvidenzQuelle[] => {
      const inhalt = inhalte.get(url) ?? "weg";
      if (inhalt === "weg") return [];
      const ki = inhalt === "gesperrt" && q.auszug.trim() === "" && q.wiedergabe.trim() !== "";
      return [{
        titel: q.titel.trim().slice(0, 300) || url,
        url,
        auszug: (ki ? q.wiedergabe : q.auszug.trim() === "" && typeof inhalt === "object" && inhalt.art === "abstract" ? inhalt.text : q.auszug).trim().slice(0, AUSZUG_HOECHSTENS),
        art: q.art,
        jahr: q.jahr,
        umfang: inhalt === "gesperrt" ? (ki ? "ki" : "auszug") : inhalt.art === "abstract" ? "auszug" : "ganz",
        seiten: typeof inhalt === "object" && inhalt.art === "pdf" ? inhalt.seiten : null,
      }];
    });
  }

  /** Ticket 726: Schreibt den Bericht aus dem Text der Seiten. Ticket 770: Danach prüft der Code jeden Beleg daran. */
  async function berichtAus(
    { auftrag, teilfragen, quellen }: { auftrag: string; teilfragen: Suchfrage[]; quellen: Berichtsquelle[] },
    inhalte: Inhalte,
    lauf: Pick<Auftrag, "personId" | "sessionId" | "abbruch">,
  ): Promise<Recherchebericht> {
    const texte = new Map<string, string>();
    for (const [url, inhalt] of inhalte) if (typeof inhalt === "object") texte.set(url, await inhaltAlsText(inhalt));
    const daten = quellen.map((q) => {
      const ganz = texte.get(weblink(q.url) ?? "");
      return ganz === undefined
        ? `<quelle>\n${q.titel}\n${q.url}\n${q.ki ? "KI-erzeugtes Dokument\n" : ""}\n${q.auszug}\n</quelle>`
        : `<quelle>\n${q.titel}\n${q.url}\n\n${abschnitte(ganz, teilfragen)}\n</quelle>`;
    });
    const fragen = teilfragen.length === 0 ? "" : `\n<teilfragen>\n${teilfragen.map((f) => f.frage).join("\n")}\n</teilfragen>`;
    const { titel, text, belege } = await gateway.geformt(
      {
        ...lauf,
        zweck: "websuche",
        regeln: [REGELN_FUER_ALLE, REGELN_BERICHT].join("\n\n"),
        rahmen: "",
        verlauf: [{ rolle: "person", text: `<auftrag>\n${auftrag}\n</auftrag>${fragen}\n<quellen>\n${daten.join("\n")}\n</quellen>` }],
        form: `{"titel":"…","text":"…","belege":[{"nr":1,"url":"https://…","zitat":"…"}]}`,
      },
      berichtSchema,
    );
    if (text.trim() === "") throw new WebsucheFehler("Turny hat keinen Bericht geschrieben.");
    return { titel: titel.trim().slice(0, 300) || "Recherchebericht", text: await berichtPruefen(text.trim(), belege, texte, lauf) };
  }

  /**
   * Ticket 770: Der Code sucht jedes Zitat auf der Seite. Ticket 773: Ein Aufruf vergleicht jede Aussage mit der Stelle und
   * korrigiert sie einmal. Was offen bleibt, trägt eine Marke. `texte`: je Adresse der ganze Text, den Turned gelesen hat.
   */
  async function berichtPruefen(roh: string, belege: Beleg[], texte: Map<string, string>, lauf: Pick<Auftrag, "personId" | "sessionId" | "abbruch">): Promise<string> {
    const seiten = new Map([...texte].map(([url, t]) => [url, suchseite(t)]));
    const befund = new Map(belege.map((b) => {
      const seite = seiten.get(weblink(b.url) ?? "");
      return [b.nr, seite === undefined ? ("unlesbar" as const) : { stelle: zitatstelle(b.zitat, seite) }] as const;
    }));
    const stellen = [...befund].flatMap(([nr, b]) => (b === "unlesbar" || b.stelle === null ? [] : [`<stelle>\n[B${String(nr)}]\n${b.stelle}\n</stelle>`]));
    const { text, offen } = stellen.length === 0 ? { text: roh, offen: new Set<number>() } : await gateway
      .geformt(
        {
          ...lauf,
          zweck: "websuche",
          regeln: [REGELN_FUER_ALLE, REGELN_PRUEFUNG].join("\n\n"),
          rahmen: "",
          verlauf: [{ rolle: "person", text: `<bericht>\n${roh}\n</bericht>\n${stellen.join("\n")}` }],
          form: `{"korrekturen":[{"nr":1,"alt":"…","neu":"…"}]}`,
        },
        pruefungSchema,
      )
      .then(({ korrekturen }) => korrigieren(roh, korrekturen))
      .catch((fehler: unknown) => {
        // Der Bericht ist geschrieben. Ohne diese Prüfung gilt nur die der Zitate.
        if (fehler instanceof Abgebrochen) throw fehler;
        console.error("Aussagen des Rechercheberichts nicht geprüft:", fehler);
        return { text: roh, offen: new Set<number>() };
      });
    return text.replace(/[ \t]*\[B(\d+)\]/g, (_, n: string) => {
      const b = befund.get(Number(n));
      if (b === "unlesbar") return " **[nicht prüfbar]**";
      if (!b || b.stelle === null) return " **[Beleg nicht gefunden]**";
      return offen.has(Number(n)) ? " **[Quelle stützt das nicht]**" : "";
    });
  }

  return {
    weg,
    planen: async (personId, wunsch, lernziele, sessionId) => {
      const { teilfragen, rueckfragen } = await gateway.geformt(
        {
          personId,
          ...(sessionId === null ? {} : { sessionId }),
          zweck: "websuche",
          regeln: [REGELN_FUER_ALLE, REGELN_PLAN].join("\n\n"),
          rahmen: "",
          verlauf: [{ rolle: "person", text: auftragstext(wunsch) + (lernziele === "" ? "" : `\n<lernziele>\n${lernziele}\n</lernziele>`) }],
          form: `{"teilfragen":["…"],"rueckfragen":[{"frage":"…","antworten":["…","…"]}]}`,
        },
        planSchema,
      );
      return {
        teilfragen: teilfragen.map((f) => f.trim().slice(0, 500)).filter((f) => f !== ""),
        rueckfragen: rueckfragenKuerzen(rueckfragen),
      };
    },
    berichten: async (personId, anfrage, sessionId) =>
      berichtAus(anfrage, await seitenLesen(personId, anfrage.quellen.map((q) => q.url)), { personId, ...(sessionId === null ? {} : { sessionId }) }),
    suchen: async (personId, wunsch, sessionId, abbruch) => {
      const ueber = await weg(personId);
      if (ueber === null) throw new KeinSuchschluessel("Kein Zugang, der im Web suchen kann.");
      const auftrag: Auftrag = {
        personId,
        zweck: "websuche",
        regeln: [REGELN_FUER_ALLE, REGELN, ...(ueber === "tavily" ? [REGELN_RUNDEN] : [])].join("\n\n"),
        rahmen: "",
        verlauf: [{ rolle: "person", text: auftragstext(wunsch) + (wunsch.teilfragen.length === 0 ? "" : `\n<teilfragen>\n${wunsch.teilfragen.join("\n")}\n</teilfragen>`) }],
        ...(sessionId === null ? {} : { sessionId }),
        ...(abbruch ? { abbruch } : {}),
      };
      try {
        const ergebnis =
          ueber === "tavily"
            ? await inRunden(auftrag, sessionId)
            : await gateway.geformt({ ...auftrag, form: `{${FORM_ERGEBNIS}}`, websuche: { hoechstens: SUCHEN_HOECHSTENS } }, ergebnisSchema);
        const inhalte = await seitenLesen(personId, ergebnis.quellen.map((q) => q.url));
        const quellen = pruefen(ergebnis, inhalte);
        // Eine Quelle ohne jeden Text belegt nichts.
        const da = new Set(quellen.filter((q) => q.umfang === "ganz" || q.auszug !== "").map((q) => q.url));
        const teilfragen = ergebnis.teilfragen.map((f) => ({ frage: f.frage.trim(), begriffe: f.begriffe, belegt: f.quellen.some((a) => da.has(weblink(a) ?? "")) })).filter((f) => f.frage !== "");
        if (!ergebnis.bericht || quellen.length === 0) return { teilfragen, quellen, bericht: null };
        const bericht = await berichtAus(
          { auftrag: wunsch.frage, teilfragen, quellen: quellen.map((q) => ({ ...q, ki: q.umfang === "ki" })) },
          inhalte,
          { personId, ...(sessionId === null ? {} : { sessionId }), ...(abbruch ? { abbruch } : {}) },
        ).catch((fehler: unknown) => {
          // Die Quellen sind gefunden. Scheitert nur der Bericht, bleiben sie, und die Person kann ihn mit dem Knopf verlangen.
          if (fehler instanceof Abgebrochen) throw fehler;
          console.error("Recherchebericht nicht geschrieben:", fehler);
          return null;
        });
        return { teilfragen, quellen, bericht };
      } catch (fehler) {
        if (!(fehler instanceof ZuVieleSuchen)) throw fehler;
        throw new WebsucheFehler(`Turny brauchte mehr als ${String(SUCHEN_HOECHSTENS)} Suchen und hat aufgehört. Grenz den Auftrag ein.`, { cause: fehler });
      }
    },
  };
}

/**
 * GET /api/evidenz: ob und worüber Turny im Web suchen kann. POST /api/evidenz/suche: der Auftrag, in vorgaenge.ts eingetragen.
 * POST /api/evidenz/plan: Teilfragen und Rückfragen vor der Suche. POST /api/evidenz/bericht: der Bericht zu den Quellen einer Suche.
 */
export function evidenzRouten({ evidenz, db }: { evidenz: EvidenzDienst; db: Datenbank }) {
  const routen = new Hono<Angemeldet>();

  /** Der Auftrag mit dem, was die Person auf Rückfragen geantwortet hat. */
  function suchwunsch({ auftrag, quellen, andere, antworten }: Pick<z.infer<typeof evidenzAnfrageSchema>, "auftrag" | "quellen" | "andere" | "antworten">): Suchwunsch {
    const geklaert = antworten.map((a) => `\n${a.frage} ${a.antwort}`).join("");
    return { frage: auftrag + geklaert, quellen, andere };
  }

  /** Name des Themas und die Lernziele, die Turny sehen darf. In einer Session ohne Thema deren eigene. */
  const lernzieltext = (personId: string, themaId: string | null, sessionId: string | undefined) =>
    alsPerson(db, personId, async (tx) => {
      const [s] = sessionId === undefined ? [] : await tx.select({ themaId: session.themaId }).from(session).where(eq(session.id, sessionId));
      const ausThema = s?.themaId ?? themaId;
      if (ausThema === null && sessionId === undefined) return "";
      const [t] = ausThema === null ? [] : await tx.select({ name: thema.name }).from(thema).where(eq(thema.id, ausThema));
      const ziele = await tx
        .select({ wortlaut: lernziel.wortlaut })
        .from(lernziel)
        .where(and(ausThema === null ? eq(lernziel.sessionId, sessionId ?? "") : eq(lernziel.themaId, ausThema), eq(lernziel.ausKontextEntfernt, false)))
        .orderBy(asc(lernziel.nr));
      return [...(t ? [`Thema: ${t.name}`] : []), ...ziele.map((z) => `- ${z.wortlaut}`)].join("\n");
    });

  routen.get("/evidenz", async (c) => c.json<EvidenzStand>({ weg: await evidenz.weg(c.var.personId) }));

  routen.post("/evidenz/suche", async (c) => {
    const { sessionId, teilfragen, ...anfrage } = await eingabeLesen(c, evidenzAnfrageSchema);
    const { personId } = c.var;
    try {
      return c.json<Evidenz>(await evidenz.suchen(personId, { ...suchwunsch(anfrage), teilfragen }, sessionId ?? null, c.var.abbruch));
    } catch (fehler) {
      return fehlerAntwort(c, fehler instanceof Abgebrochen ? new WebsucheFehler("Die Suche ist abgebrochen.") : fehler);
    }
  });

  routen.post("/evidenz/plan", async (c) => {
    const { sessionId, themaId, antworten, ...anfrage } = await eingabeLesen(c, suchplanAnfrageSchema);
    const { personId } = c.var;
    try {
      const wunsch = suchwunsch({ ...anfrage, antworten: antworten ?? [] });
      const plan = await evidenz.planen(personId, wunsch, await lernzieltext(personId, themaId, sessionId), sessionId ?? null);
      return c.json<Suchplan>(antworten === undefined ? plan : { ...plan, rueckfragen: [] });
    } catch (fehler) {
      return fehlerAntwort(c, fehler);
    }
  });

  routen.post("/evidenz/bericht", async (c) => {
    const { sessionId, ...anfrage } = await eingabeLesen(c, evidenzBerichtAnfrageSchema);
    try {
      return c.json<Recherchebericht>(await evidenz.berichten(c.var.personId, anfrage, sessionId ?? null));
    } catch (fehler) {
      return fehlerAntwort(c, fehler);
    }
  });

  return routen;
}
