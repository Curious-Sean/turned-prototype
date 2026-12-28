// Turnys Antwort in einem Schritt, Ticket 13. Hinter jeder Aussage steht ihr Beleg als Marke wie im Material,
// [D1 S. 3] oder bei Transkripten [D2 00:12:30]. Ticket 130: Die Marke einer Seite trägt ein kurzes Zitat der Stelle,
// [D1 S. 3 "senken die Nachlast"]. Ticket 132 löst das Zitat ab: Die Marke nennt die Zeilen der Seite, [D1 S. 3 Z2-3],
// und steht vor der Aussage, die sie trägt. Ältere Nachrichten mit Marken dahinter, mit oder ohne Zitat, gelten weiter,
// siehe `markenVorn`. Ticket 139: Eine Marke gilt nur in ihrer Zeile, und die Kurzform [Z6] übernimmt Dokument und Seite
// der letzten Marke einer Seite davor, siehe `abschnitteVorn` und `kurzformenAufloesen`. Am Ende steht die Frage an die Person im Tag <frage>.
// Server und Oberfläche zerlegen den Text gleich: der Server für die offene Frage, die Oberfläche für die Knöpfe.
// Ticket 15: Stellt Turny eine Lernzielfrage, legt er im Tag <fragedaten> verborgen die Bewertungspunkte fest. Der Tag
// bleibt im Verlauf für das Modell, die Person sieht nur, was `sichtbar` übrig lässt.
// Ticket 17: Den Hinweis schreibt Turny in den Tag <hinweis kategorie="...">, vor die Frage. Die Oberfläche zeigt ihn
// als eigene Karte mit seiner Kategorie. Ticket 88: ein Hinweis pro Turn. Schreibt Turny mehrere, gilt der erste.

import { fachzeichenHerausnehmen, type Fachzeichen } from "./fachzeichen";
import { svgBereinigen } from "./svg-diagramm";
import { GUTTUN_LAENGE_MAX, guttunListeSchema, hinweisKategorieSchema, type GuttunListe, type HinweisKategorie } from "./schemas";

/**
 * Turnys Text ohne den Datensatz der Frage und ohne den Plan im Tag <plan>, so wie die Person ihn sieht. Geht auch
 * mitten im Stream: Ein offener Datensatz und ein halb geschriebener Tag am Ende fallen weg. Darum wächst das Ergebnis mit
 * dem Stream nur an.
 */
export function sichtbar(text: string): string {
  return text
    .replace(/<fragedaten>[\s\S]*?<\/fragedaten>/g, "")
    .replace(/<fragedaten>[\s\S]*$/, "")
    // Ticket 83: Turnys geänderter Plan im Planmodus. Die Person sieht ihn oben als Graph.
    .replace(/\s*<plan>[\s\S]*?<\/plan>/g, "")
    .replace(/\s*<plan>[\s\S]*$/, "")
    // Ticket 85: die Etappen einer Aufgabe samt Musterantworten. Die Person sieht nur die Etappe, die der Code anfügt.
    .replace(/\s*<aufgabe>[\s\S]*?<\/aufgabe>/g, "")
    .replace(/\s*<aufgabe>[\s\S]*$/, "")
    // Ticket 110: die Vermutungen der Feinfrage und die Marken für Knöpfe. Der Code zeigt sie als Knöpfe und Link.
    .replace(/\s*<vermutung>[\s\S]*?<\/vermutung>/g, "")
    .replace(/\s*<vermutung>[\s\S]*$/, "")
    // Ticket 205: was Turny zum Speichern anbietet, steht als Knopf unter der Nachricht.
    .replace(/\s*<merken\b[^>]*>[\s\S]*?<\/merken>/g, "")
    .replace(/\s*<merken\b[^>]*>[\s\S]*$/, "")
    .replace(/\s*<(planwahl|offene_frage|einstellungen|feiern)\s*\/>/g, "")
    // Ticket 555: Steht hinter dem "<" noch das Ende eines Codeblocks, ist es kein Tag, sondern ein Zeichen einer Formel.
    .replace(/<[^>]*$/, (ende) => (ende.includes("```") ? ende : ""));
}

/** Ticket 110: die Vermutungen, die Turny in der Feinfrage anbietet, jede in ihrem Tag <vermutung>. */
export function vermutungenLesen(text: string): string[] {
  return [...text.matchAll(/<vermutung>([\s\S]*?)<\/vermutung>/g)].map((m) => (m[1] ?? "").trim()).filter((v) => v !== "");
}

/** Ticket 205: was Turny zum Speichern anbietet, jedes in seinem Tag <merken liste="ressourcen"> oder <merken liste="feiern">. */
export function merkenLesen(text: string): { liste: GuttunListe; text: string }[] {
  return [...text.matchAll(/<merken\s+liste="(\w+)"\s*>([^<]*)<\/merken>/g)].flatMap((m) => {
    const liste = guttunListeSchema.safeParse(m[1]);
    const eintrag = (m[2] ?? "").trim().replace(/\s+/g, " ");
    return liste.success && eintrag !== "" && eintrag.length <= GUTTUN_LAENGE_MAX ? [{ liste: liste.data, text: eintrag }] : [];
  });
}

/** Tickets 110 und 205: ob Turny eine der Marken <planwahl/>, <offene_frage/>, <einstellungen/> oder <feiern/> gesetzt hat. */
export function hatMarke(text: string, marke: "planwahl" | "offene_frage" | "einstellungen" | "feiern"): boolean {
  return new RegExp(`<${marke}\\s*/>`).test(text);
}

/**
 * Wo eine Aussage im Material steht: Kürzel des Dokuments, dazu Seite oder Zeitmarke. `zeilen`: die Zeilen der Seite,
 * die Turny in der Marke nennt, gezählt wie in `zeilenNummerieren` (Ticket 132), `bis` eingeschlossen. `zitat`: die
 * Wörter der Seite aus älteren Marken (Ticket 130). Beide fehlen bei Zeitmarken und bei Marken nur mit Seite.
 */
export interface Beleg {
  dokument: string;
  seite: number | null;
  zeitmarke: string | null;
  zeilen?: { von: number; bis: number };
  zitat?: string;
}

/**
 * Ein Stück Text mit dem Beleg dahinter. null: Turny hat die Aussage nicht belegt. `modellwissen`: Turny hat sie mit der
 * Marke [Modellwissen] als Aussage ohne Fundstelle gekennzeichnet (Ticket 22, Glossar, Modellwissen). `vorn`: Die
 * Marke stand im Text vor der Aussage (Ticket 132). Die Oberfläche zeigt den Knopf in beiden Fällen hinter dem Text.
 * `umbruch`: so viele Zeilenumbrüche stehen in Turnys Text zwischen dem Abschnitt davor und diesem (Ticket 139).
 * Ein Beleg mit leerem `dokument` stammt aus einer Kurzform wie [Z6] ohne Marke einer Seite davor: Die Stelle ist unklar.
 */
export interface Abschnitt {
  text: string;
  beleg: Beleg | null;
  modellwissen?: true;
  vorn?: true;
  umbruch?: number;
}

/** Die Marke, die Turny hinter eine Aussage ohne Fundstelle setzt. Gleich in jeder Sprache, wie die Marke [D1 S. 3]. */
export const MODELLWISSEN_MARKE = "[Modellwissen]";

/** Ein Hinweis im Tag <hinweis>. `kategorie`: die Kategorie, die Turny nennt. null: keine oder eine unbekannte. */
export interface ZerlegterHinweis {
  kategorie: HinweisKategorie | null;
  abschnitte: Abschnitt[];
}

export interface ZerlegteAntwort {
  abschnitte: Abschnitt[];
  /** Der Hinweis des Turns, der erste, den Turny schrieb. Fehlt, wenn keiner kam. */
  hinweis?: ZerlegterHinweis;
  /** Die Frage an die Person. null, solange keine kam. */
  frage: string | null;
  /** Ticket 602: Turny schreibt gerade an einem SVG, der Codeblock am Ende ist noch offen. */
  zeichnet?: true;
  /** Ticket 120: der Quelltext jedes fertigen Diagramms, Mermaid oder bereinigtes SVG (Ticket 602). Fehlt, wenn keines kam. */
  diagramme?: string[];
  /** Ticket 555: jede Formel, Strukturformel und Notenzeile. Fehlt, wenn keine kam. */
  fachzeichen?: Fachzeichen[];
  /** Ticket 22: ein Widerspruch im Material mit beiden Fundstellen. Fehlt, wenn keiner kam. */
  widerspruch?: Widerspruch;
}

/**
 * Ein Widerspruch im Material (Glossar): zwei Fundstellen, die einander widersprechen, jede mit ihrem Wortlaut. Turny
 * entscheidet nicht, welche gilt. `vorschlag`: wie die Person das klären kann, null ohne Vorschlag.
 */
export interface Widerspruch {
  stellen: [Abschnitt & { beleg: Beleg }, Abschnitt & { beleg: Beleg }];
  vorschlag: string | null;
}

/** Ein Widerspruch, fertig oder am Ende des Texts noch offen. */
const WIDERSPRUCH = /<widerspruch>([\s\S]*?)(<\/widerspruch>|$)/g;
const VORSCHLAG = /<vorschlag>([\s\S]*?)<\/vorschlag>/;

/**
 * Liest den Inhalt eines Tags <widerspruch>. Mit weniger als zwei Fundstellen ist es keiner, dann gilt der Inhalt als
 * gewöhnlicher Text.
 */
function widerspruchLesen(inhalt: string, vorn: boolean): Widerspruch | null {
  const vorschlag = VORSCHLAG.exec(inhalt)?.[1]?.trim() ?? null;
  const stellen = abschnitteAus(inhalt.replace(VORSCHLAG, ""), vorn).filter((a): a is Abschnitt & { beleg: Beleg } => a.beleg !== null);
  const [a, b] = stellen;
  return a && b ? { stellen: [a, b], vorschlag: vorschlag || null } : null;
}

/** Ein Codeblock mit einem Diagramm, SVG (Ticket 602) oder Mermaid, fertig oder am Ende des Texts noch offen. */
const DIAGRAMM = /```(mermaid|svg)[^\S\n]*(?:\n([\s\S]*?)(```|$)|$)/g;

/**
 * Der Kern einer Marke ohne Klammern: Kürzel, dann Seite oder Zeitmarke. Hinter der Seite stehen Zeilen wie Z2-3 oder
 * Z5 (Ticket 132), auch "Z. 2–3", oder in älteren Marken ein Zitat (Ticket 130). Das Zitat steht in geraden oder
 * deutschen Anführungszeichen, auch nach Komma oder Doppelpunkt, und darf einen Zeilenumbruch enthalten.
 */
const FUNDSTELLE = String.raw`(D\d+) (?:S\. (\d+)(?:,?\s*Z\.?\s?(\d+)(?:\s?[-–]\s?Z?\.?\s?(\d+))?|[,:]?\s*["„“”]([^"„“”\]]{1,300})["“”])?|(\d{1,2}:\d{2}:\d{2}))`;

/** Der Kern der Kurzform ohne Klammern (Ticket 139): nur Zeilen, wie Z6 oder Z6-8. */
const KURZFORM = String.raw`Z\.?\s?(\d+)(?:\s?[-–]\s?Z?\.?\s?(\d+))?`;

/**
 * Dieses Zeichen setzt `kurzformenAufloesen` in eine aufgelöste Kurzform, [Z6] wird zu [\uE000D1 S. 15 Z6]. So weiss
 * `abschnitteVorn` noch, dass Turny die Kurzform schrieb. Das Zeichen liegt im privaten Bereich von Unicode.
 */
const KURZ = "\uE000";

/**
 * Eine Marke im Text: die einer Fundstelle, [Modellwissen] oder eine Kurzform. Gruppe 1: das Zeichen `KURZ`. Gruppen 2
 * bis 7: `FUNDSTELLE`. Gruppe 8: Modellwissen. Gruppen 9 und 10: die Zeilen einer Kurzform ohne Marke einer Seite davor.
 */
const MARKE = new RegExp(String.raw`\[(?:(${KURZ})?${FUNDSTELLE}|(Modellwissen)|${KURZFORM})\]`, "g");

/** Eine angefangene Marke am Ende des Texts, mitten im Stream. Sie erscheint erst, wenn sie fertig ist. */
const HALBE_MARKE = /\[(?:D\d*(?:\s[^\]]*)?|M[a-z]*|Z\.?\s?\d*(?:\s?[-–]\s?Z?\.?\s?\d*)?)?$/;

const MARKE_ODER_KURZFORM = new RegExp(String.raw`\[(?:${FUNDSTELLE}|${KURZFORM})\]`, "g");

/**
 * Ticket 139: Schreibt jede Kurzform wie [Z6] oder [Z6-8] zur vollen Marke aus, mit Dokument und Seite der letzten
 * Marke einer Seite davor im selben Text. Zeitmarken zählen dabei nicht. Eine Kurzform ohne solche Marke bleibt stehen.
 */
function kurzformenAufloesen(text: string): string {
  let stand: string | null = null;
  return text
    .replaceAll(KURZ, "")
    .replace(MARKE_ODER_KURZFORM, (ganz: string, ...g: (string | undefined)[]) => {
      const [dokument, seite, , , , , von, bis] = g;
      if (dokument !== undefined && seite !== undefined) {
        stand = `${dokument} S. ${seite}`;
        return ganz;
      }
      if (typeof von !== "string" || stand === null) return ganz;
      return `[${KURZ}${stand} Z${von}${typeof bis === "string" ? `-${bis}` : ""}]`;
    });
}

/** Die Gruppen von `FUNDSTELLE` in ihrer Reihenfolge, ohne den ganzen Treffer. */
type Fundstellengruppen = [
  dokument: string | undefined,
  seite: string | undefined,
  zeileVon: string | undefined,
  zeileBis: string | undefined,
  zitat: string | undefined,
  zeitmarke: string | undefined,
];

/** Der Beleg aus den Gruppen von `FUNDSTELLE`. */
function belegAus([dokument = "", seite, zeileVon, zeileBis, zitat, zeitmarke]: Fundstellengruppen): Beleg {
  const beleg: Beleg = { dokument, seite: seite === undefined ? null : Number(seite), zeitmarke: zeitmarke ?? null };
  if (zeileVon !== undefined) beleg.zeilen = { von: Number(zeileVon), bis: Number(zeileBis ?? zeileVon) };
  if (zitat?.trim()) beleg.zitat = zitat.trim().replace(/\s+/g, " ");
  return beleg;
}

/**
 * Liest eine einzelne Marke wie [D1 S. 3 Z2-3], [D1 S. 3], [D1 S. 3 "senken die Nachlast"] oder [D2 00:12:30], mit
 * oder ohne Klammern. null: keine Marke.
 */
export function belegLesen(marke: string): Beleg | null {
  const treffer = new RegExp(String.raw`^\[?${FUNDSTELLE}\]?$`).exec(marke.trim());
  return treffer ? belegAus(treffer.slice(1) as Fundstellengruppen) : null;
}

/**
 * Ticket 400: Liest ein Feld mit einer oder mehreren Marken, getrennt durch ";" oder ",", etwa
 * [D1 S. 5 Z1-7; D1 S. 15 Z1-9] oder [D1 S. 5 Z1-7], [D1 S. 15 Z1-9], oder in eigenen Klammern verbunden mit "und". Eine Marke ohne Kürzel wie in
 * [D1 S. 5 Z1-7; S. 6 Z2] gilt im Dokument der Marke davor. null: Ein Teil ist keine Marke.
 */
export function belegeLesen(feld: string): Beleg[] | null {
  let dokument = "";
  const teile = feld
    .trim()
    .replace(/^\[|\]$/g, "")
    // Ein Komma trennt nur vor einer Marke, in "S. 3, Z2" gehört es zur Marke. "und" trennt nur zwischen Klammern.
    .split(/\]?\s*[;,]\s*\[?(?=D\d|S\.)|\]\s*und\s*\[(?=D\d|S\.)/)
    .map((t) => t.trim())
    .filter((t) => t !== "")
    .map((t) => {
      if (t.startsWith("S.")) return `${dokument} ${t}`;
      dokument = /^D\d+/.exec(t)?.[0] ?? "";
      return t;
    });
  const belege = teile.map(belegLesen);
  return belege.length > 0 && belege.every((b) => b !== null) ? belege : null;
}

/**
 * Turnys Text mit jeder Marke einer Seite nur mit Kürzel und Seite, für Stellen, die den Text so zeigen, wie er ist
 * (Ticket 130). Zeilen und Zitat sieht die Person nie als Text, nur den Ort, an den sie führen (Ticket 132). Eine
 * angefangene Marke am Ende fällt weg, mitten im Stream. Ticket 139: Eine Kurzform wie [Z6] zeigt Kürzel und Seite der
 * Marke, auf die sie sich bezieht. Ohne solche Marke fällt sie weg.
 */
export function ohneZitate(text: string): string {
  return kurzformenAufloesen(text)
    .replace(new RegExp(String.raw`\s*\[${KURZFORM}\]`, "g"), "")
    .replace(MARKE, (ganz, _kurz: string | undefined, dokument: string | undefined, seite: string | undefined) =>
      dokument && seite ? `[${dokument} S. ${seite}]` : ganz,
    )
    .replace(HALBE_MARKE, "");
}

/** Eine Marke mit Zeilen und eine Marke einer Seite ohne Zeilen, für `markenVorn`. */
const ZEILENMARKE = /\[D\d+ S\. \d+,?\s*Z\.?\s?\d/;
const SEITENMARKE = /\[D\d+ S\. \d+[\]"„“”,:]/;

/**
 * Ob die Marken eines Texts vor ihrer Aussage stehen (Ticket 132) oder dahinter wie in älteren Nachrichten. Vorn,
 * sobald eine Marke Zeilen nennt. Dahinter, wenn eine Marke einer Seite keine Zeilen nennt, mit oder ohne Zitat. Ohne
 * Marke einer Seite gilt vorn: Eine ältere Nachricht nur mit Zeitmarken oder [Modellwissen] zeigt den Knopf dann
 * trotzdem hinter derselben Aussage, nur ihr Abschnitt endet leer.
 */
function markenVorn(text: string): boolean {
  return ZEILENMARKE.test(text) || !SEITENMARKE.test(text);
}

/**
 * Zerlegt Turnys Antwort in Abschnitte mit Beleg und die Frage. Geht auch mitten im Stream: Eine angefangene Frage
 * gilt schon als Frage, ein halb geschriebener Tag am Ende fällt weg.
 */
export function antwortZerlegen(text: string): ZerlegteAntwort {
  const ohneHalbenTag = sichtbar(text);
  const start = ohneHalbenTag.indexOf("<frage>");
  const vorFrage = start < 0 ? ohneHalbenTag : ohneHalbenTag.slice(0, start);
  const frage = start < 0 ? null : ohneHalbenTag.slice(start + "<frage>".length).replace("</frage>", "").trim();
  // Die Diagramme stehen ausserhalb der Abschnitte. Ein offener Block mitten im Stream erscheint erst, wenn er fertig ist.
  const { rest, fachzeichen } = fachzeichenHerausnehmen(vorFrage, start >= 0);
  const diagramme: string[] = [];
  let zeichnet = false as boolean;
  const ohneDiagramme = rest.replace(DIAGRAMM, (_ganz, art: string, quelltext: string | undefined, ende: string | undefined) => {
    if (ende !== "```") zeichnet = art === "svg";
    else if (art === "mermaid") diagramme.push((quelltext ?? "").trim());
    else {
      // Das SVG ist fremder Inhalt: Hier kommt nur das neu geschriebene durch, auch mitten im Stream.
      const svg = svgBereinigen(quelltext ?? "");
      if (svg.ok) diagramme.push(svg.svg);
    }
    return "";
  });
  const vorn = markenVorn(ohneHalbenTag);
  // Ticket 139: Kurzformen zuerst ausschreiben, solange der Text noch in Turnys Reihenfolge steht.
  const ausgeschrieben = kurzformenAufloesen(ohneDiagramme);
  // Ein offener Widerspruch mitten im Stream erscheint erst, wenn er fertig ist. Es gilt der erste.
  let widerspruch: Widerspruch | undefined;
  const ohneWiderspruch = ausgeschrieben.replace(WIDERSPRUCH, (_ganz, inhalt: string, ende: string) => {
    if (ende === "") return "";
    const gelesen = widerspruch ? null : widerspruchLesen(inhalt, vorn);
    if (gelesen) {
      widerspruch = gelesen;
      return "";
    }
    return inhalt.replace(VORSCHLAG, "$1");
  });
  let hinweis: ZerlegterHinweis | undefined;
  let rumpf = "";
  let bisher = 0;
  // Der letzte Hinweis darf offen sein, mitten im Stream. Jeder Hinweis nach dem ersten fällt weg.
  for (const treffer of ohneWiderspruch.matchAll(HINWEIS)) {
    rumpf += ohneWiderspruch.slice(bisher, treffer.index);
    hinweis ??= { kategorie: kategorieLesen(treffer[1]), abschnitte: abschnitteAus(treffer[2] ?? "", vorn) };
    bisher = treffer.index + treffer[0].length;
  }
  rumpf += ohneWiderspruch.slice(bisher);
  rumpf = rumpf.replace(HALBE_MARKE, "");
  const zerlegt: ZerlegteAntwort = { abschnitte: abschnitteAus(rumpf, vorn), frage };
  if (hinweis) zerlegt.hinweis = hinweis;
  if (diagramme.length > 0) zerlegt.diagramme = diagramme;
  if (zeichnet) zerlegt.zeichnet = true;
  if (fachzeichen.length > 0) zerlegt.fachzeichen = fachzeichen;
  if (widerspruch) zerlegt.widerspruch = widerspruch;
  return zerlegt;
}

/** Ein Hinweis mit Kategorie, fertig oder am Ende des Texts noch offen. */
const HINWEIS = /<hinweis(?:\s+kategorie="([^"]*)")?\s*>([\s\S]*?)(?:<\/hinweis>|$)/g;

function kategorieLesen(roh: string | undefined): HinweisKategorie | null {
  const k = hinweisKategorieSchema.safeParse(roh?.trim().toLowerCase());
  return k.success ? k.data : null;
}

/** Der erste fertige Hinweis mit Kategorie und Wortlaut, wie Turny ihn schrieb. Leere zählen nicht. null: keiner. */
export function hinweisLesen(text: string): { kategorie: HinweisKategorie | null; wortlaut: string } | null {
  return (
    [...sichtbar(text).matchAll(/<hinweis(?:\s+kategorie="([^"]*)")?\s*>([\s\S]*?)<\/hinweis>/g)]
      .map((t) => ({ kategorie: kategorieLesen(t[1]), wortlaut: (t[2] ?? "").trim() }))
      .find((h) => h.wortlaut !== "") ?? null
  );
}

/** Eine Fundstelle in Turnys Text mit der Aussage, die sie trägt. */
export interface BelegteAussage {
  /**
   * Der Satz an der Marke: der erste danach, wenn sie vorn steht, sonst der letzte davor. Folgt eine Marke direkt auf
   * eine andere, gilt deren Aussage.
   */
  aussage: string;
  beleg: Beleg;
  /** Der Abschnitt, hinter dem die Marke steht. */
  abschnitt: Abschnitt;
}

/**
 * Die Fundstellen im Text einer zerlegten Antwort, in ihrer Reihenfolge. Die Quellenprüfung (Ticket 21) speichert ihre
 * Urteile so, die Oberfläche ordnet sie so wieder zu. Fundstellen im Hinweis fehlen: Ein Hinweis zeigt auf die Stelle,
 * ohne den Fakt zu nennen, den sie trägt. Die beiden Fundstellen eines Widerspruchs stehen am Ende.
 */
export function belegteAbschnitte(zerlegt: ZerlegteAntwort): BelegteAussage[] {
  const liste: BelegteAussage[] = [];
  const saetze = aussagen(zerlegt.abschnitte);
  zerlegt.abschnitte.forEach((abschnitt, i) => {
    if (abschnitt.beleg) liste.push({ aussage: saetze[i] ?? "", beleg: abschnitt.beleg, abschnitt });
  });
  // Ticket 22: Die Fundstellen eines Widerspruchs nach denen im Text. Jede nennt einen Fakt mit Wortlaut.
  for (const abschnitt of zerlegt.widerspruch?.stellen ?? []) {
    liste.push({ aussage: (abschnitt.vorn ? ersterSatz : letzterSatz)(abschnitt.text), beleg: abschnitt.beleg, abschnitt });
  }
  return liste;
}

/**
 * Die Aussage an jeder Marke: der erste Satz des Abschnitts, wenn die Marke vorn stand, sonst der letzte. Ohne eigenen
 * Text, etwa bei einer Marke direkt neben einer anderen, gilt die Aussage davor.
 */
export function aussagen(abschnitte: readonly Abschnitt[]): string[] {
  let vorige = "";
  return abschnitte.map((a) => (vorige = (a.vorn ? ersterSatz : letzterSatz)(a.text) || vorige));
}

/** Die Sätze eines Texts. Ein Satz endet an Punkt, Ausrufe- oder Fragezeichen vor Leerraum. */
function saetzeIn(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[\s.!?,;:]+/, "").trim())
    .filter((s) => s !== "");
}

function letzterSatz(text: string): string {
  return saetzeIn(text).at(-1) ?? "";
}

function ersterSatz(text: string): string {
  return saetzeIn(text)[0] ?? "";
}

/** Was eine Marke über den Abschnitt sagt, den sie trägt. */
type Markeninhalt = Pick<Abschnitt, "beleg" | "modellwissen">;

/** Eine gelesene Marke. `kurz`: Turny schrieb die Kurzform wie [Z6]. */
interface Marke {
  inhalt: Markeninhalt;
  kurz: boolean;
}

/** Liest einen Treffer von `MARKE`. Eine Kurzform ohne Marke einer Seite davor bekommt einen Beleg ohne Dokument. */
function markeLesen(treffer: RegExpMatchArray): Marke {
  if (treffer[8]) return { inhalt: { beleg: null, modellwissen: true }, kurz: false };
  if (treffer[9] !== undefined) {
    const zeilen = { von: Number(treffer[9]), bis: Number(treffer[10] ?? treffer[9]) };
    return { inhalt: { beleg: { dokument: "", seite: null, zeitmarke: null, zeilen } }, kurz: true };
  }
  return { inhalt: { beleg: belegAus(treffer.slice(2, 8) as Fundstellengruppen) }, kurz: treffer[1] !== undefined };
}

/**
 * Text mit Marken in Abschnitte, jeder mit seinem Beleg oder als Modellwissen gekennzeichnet. `vorn`: siehe
 * `abschnitteVorn`. Sonst trägt jede Marke den Text davor, wie in älteren Nachrichten.
 */
function abschnitteAus(rumpf: string, vorn: boolean): Abschnitt[] {
  if (vorn) return abschnitteVorn(rumpf);
  const abschnitte: Abschnitt[] = [];
  let bisher = 0;
  for (const treffer of rumpf.matchAll(MARKE)) {
    abschnitte.push({ text: rumpf.slice(bisher, treffer.index).trim(), ...markeLesen(treffer).inhalt });
    bisher = treffer.index + treffer[0].length;
  }
  const rest = rumpf.slice(bisher).trim();
  if (rest !== "") abschnitte.push({ text: rest, beleg: null });
  return abschnitte;
}

/** Ob ein Textstück Wörter oder Zahlen enthält. Nur Satzzeichen oder Leerraum sind kein Text, an dem eine Marke hängt. */
function hatText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** Ob ein Textstück mit einem Satzende oder einem Doppelpunkt aufhört. Danach beginnt ein neuer Satz oder Satzteil. */
const SATZENDE = /[.!?:]\s*$/;

/**
 * Trennt den letzten Satz eines Textstücks ab. `schluss` ist null, wenn das Stück nur einen Satz enthält.
 */
function letztenSatzAbtrennen(text: string): { kopf: string; schluss: string | null } {
  for (const grenze of [...text.matchAll(/(?<=[.!?])\s+/g)].reverse()) {
    const kopf = text.slice(0, grenze.index).trim();
    const schluss = text.slice(grenze.index + grenze[0].length).trim();
    if (hatText(kopf) && hatText(schluss)) return { kopf, schluss };
  }
  return { kopf: text, schluss: null };
}

/**
 * Text mit Marken in Abschnitte, wenn die Marken vor ihrer Aussage stehen (Ticket 132). Ticket 139: Eine Marke gilt nur
 * in ihrer Zeile. Pro Zeile entscheidet jede Marke, welchen Text sie trägt:
 * - Folgt in der Zeile Text, trägt sie diesen Text bis zur nächsten Marke. Der Abschnitt bekommt `vorn`.
 * - Folgt kein Text, trägt sie den Text davor in der Zeile. Turny hat sie hinter die Aussage gesetzt.
 * - Eine Kurzform mitten im Satz, also hinter Text, der nicht mit Satzende oder Doppelpunkt aufhört, trägt den Text davor.
 * - Steht sie ohne Text in ihrer Zeile, trägt sie die nächste Zeile mit Text.
 * Beanspruchen zwei Marken dasselbe Stück, die eine von vorn, die andere von hinten, bekommt die hintere dessen letzten
 * Satz, die vordere den Rest. Hat das Stück nur einen Satz, tragen ihn beide. Stehen mehrere Marken ohne Text
 * dazwischen, trägt die erste den Text, jede weitere folgt mit leerem Text, damit jeder Knopf hinter der Aussage steht.
 * Text ohne Marke über mehrere Zeilen bleibt ein Abschnitt.
 */
function abschnitteVorn(rumpf: string): Abschnitt[] {
  const abschnitte: Abschnitt[] = [];
  /** Marken aus Zeilen ohne Text. Sie warten auf die nächste Zeile mit Text. */
  let wartend: Marke[] = [];
  /** Zeilenumbrüche seit dem letzten Abschnitt. */
  let umbrueche = 0;
  const legen = (text: string, marken: readonly Marke[], vorn: boolean) => {
    const letzter = abschnitte.at(-1);
    const umbruch = umbrueche > 0 && letzter ? { umbruch: umbrueche } : {};
    const [erste, ...weitere] = marken;
    if (!erste) {
      if (text === "") return;
      if (umbrueche > 0 && letzter?.beleg === null && !letzter.modellwissen) letzter.text += "\n".repeat(umbrueche) + text;
      else abschnitte.push({ text, beleg: null, ...umbruch });
    } else {
      const seite = vorn ? { vorn: true as const } : {};
      abschnitte.push({ text, ...erste.inhalt, ...seite, ...(text === "" ? {} : umbruch) });
      for (const m of weitere) abschnitte.push({ text: "", ...m.inhalt, ...seite });
    }
    if (text !== "") umbrueche = 0;
  };

  for (const zeile of rumpf.split("\n")) {
    // Die Zeile als Textstücke mit Stapeln von Marken dazwischen: texte[i], stapel[i], texte[i + 1].
    const texte: string[] = [];
    const stapel: Marke[][] = [];
    let bisher = 0;
    for (const treffer of zeile.matchAll(MARKE)) {
      const text = zeile.slice(bisher, treffer.index).trim();
      bisher = treffer.index + treffer[0].length;
      const oben = stapel.at(-1);
      if (oben && text === "") oben.push(markeLesen(treffer));
      else {
        texte.push(text);
        stapel.push([markeLesen(treffer)]);
      }
    }
    texte.push(zeile.slice(bisher).trim());

    if (!texte.some(hatText)) {
      if (stapel.length > 0) wartend.push(...stapel.flat());
      else legen(texte[0] ?? "", [], false);
      umbrueche += 1;
      continue;
    }
    if (wartend.length > 0) {
      const erster = stapel[0];
      if (erster && !hatText(texte[0] ?? "")) erster.unshift(...wartend);
      else {
        stapel.unshift(wartend);
        texte.unshift("");
      }
      wartend = [];
    }
    // Ein Stapel nur zwischen Satzzeichen, etwa der zweite in "A [Z6], [Z7].", schliesst sich dem Stapel davor an, am
    // Zeilenanfang dem danach. Die Satzzeichen dazwischen fallen weg.
    for (let i = 0; i < stapel.length && stapel.length > 1; ) {
      if (hatText(texte[i] ?? "") || hatText(texte[i + 1] ?? "")) i += 1;
      else if (i > 0) {
        stapel[i - 1]?.push(...stapel.splice(i, 1).flat());
        texte.splice(i, 1);
      } else {
        stapel[1]?.unshift(...stapel.splice(0, 1).flat());
        texte.splice(1, 1);
      }
    }
    const richtung = stapel.map((marken, i): "vor" | "nach" => {
      const davor = texte[i] ?? "";
      if (marken[0]?.kurz && hatText(davor) && !SATZENDE.test(davor)) return "vor";
      return hatText(texte[i + 1] ?? "") || !hatText(davor) ? "nach" : "vor";
    });
    /** Satzzeichen am Zeilenanfang vor einer Marke, etwa der Strich einer Liste. Sie stehen vor deren Aussage. */
    let vorsatz = "";
    texte.forEach((text, i) => {
      const links = richtung[i - 1] === "nach" ? stapel[i - 1] : undefined;
      const rechts = richtung[i] === "vor" ? stapel[i] : undefined;
      const mitVorsatz = vorsatz === "" ? text : `${vorsatz} ${text}`;
      if (links && rechts) {
        const { kopf, schluss } = letztenSatzAbtrennen(mitVorsatz);
        if (schluss === null) legen(kopf, [...links, ...rechts], true);
        else {
          legen(kopf, links, true);
          legen(schluss, rechts, false);
        }
      } else if (links) legen(mitVorsatz, links, true);
      else if (rechts) legen(text, rechts, false);
      else if (!hatText(text) && richtung[i - 1] === "vor") {
        // Satzzeichen hinter einer Marke gehören zur Aussage davor: "… entfernt [D1 S. 15 Z3]."
        const getragen = abschnitte.at(-(stapel[i - 1]?.length ?? 1));
        if (getragen) getragen.text += text;
      } else if (!hatText(text) && richtung[i] === "nach") {
        vorsatz = text;
        return;
      } else legen(text, [], false);
      vorsatz = "";
    });
    umbrueche += 1;
  }
  // Marken ohne Text bis zum Ende, etwa mitten im Stream: Der Knopf steht schon da, die Aussage folgt.
  const [erste, ...weitere] = wartend;
  if (erste) for (const m of [erste, ...weitere]) abschnitte.push({ text: "", ...m.inhalt, vorn: true });
  return abschnitte;
}
