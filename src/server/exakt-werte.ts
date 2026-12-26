import type { ExaktVorschlag } from "../shared/schemas";

// Ticket 420: Die Person umschreibt unter Exakt-Werte, welche Zahlen sitzen müssen, etwa "alle Normwerte der
// Elektrolyte". Turny sucht die passenden Zahlen einmal im Material, die Person streicht, was sie nicht will. Die übrigen
// gelten für Prompt und Prüfung als Exakt-Werte, neben den Zahlen, die sie selbst als Ziffern einträgt.

/** Eine Zahl, wie Turny sie vorschlägt: Fundstelle mit Kürzel des Dokuments, etwa "D1 S. 12". */
export interface ZahlVonTurny {
  wert: string;
  bedeutung: string;
  fundstelle: string;
}

/** Was der Code vom Material braucht, um eine Fundstelle zu prüfen. */
export interface MaterialZumPruefen {
  dateiname: string;
  seiten: { nr: number; text: string }[];
}

const ZIFFERN = /\d+(?:[.,]\d+)?/g;

/** Die Zahlen in `text`, mit Punkt statt Komma. */
function zahlenIn(text: string): string[] {
  return (text.match(ZIFFERN) ?? []).map((z) => z.replace(",", "."));
}

/** Wert zum Vergleichen: ohne Leerzeichen, Komma wie Punkt, Bindestrich wie Halbgeviertstrich. */
function vergleichbar(wert: string): string {
  return wert.toLowerCase().replace(/\s+/g, "").replace(/,/g, ".").replace(/-/g, "–");
}

/**
 * Die Vorschläge von Turny, die der Code annimmt, hinter den bisherigen. Eine Zahl bleibt nur, wenn ihre Fundstelle eine
 * Seite des Materials nennt und jede Ziffernfolge ihres Werts auf dieser Seite steht. Bei einem Dokument darf das
 * Kürzel fehlen. Bisherige Vorschläge bleiben mit ihrem Stand; ein neuer mit demselben Wert kommt nicht dazu.
 */
export function vorschlaegeAnnehmen(
  antwort: ZahlVonTurny[],
  material: MaterialZumPruefen[],
  bisher: ExaktVorschlag[],
): ExaktVorschlag[] {
  const schon = new Set(bisher.map((v) => vergleichbar(v.wert)));
  const neu = antwort.flatMap((z): ExaktVorschlag[] => {
    const treffer = /^(?:D(\d+)\s+)?S\.\s*(\d+)$/i.exec(z.fundstelle.trim());
    if (!treffer) return [];
    const stelle = treffer[1] === undefined ? (material.length === 1 ? 0 : -1) : Number(treffer[1]) - 1;
    const dokument = material[stelle];
    const seite = dokument?.seiten.find((s) => s.nr === Number(treffer[2]));
    if (!dokument || !seite) return [];
    const zahlen = zahlenIn(z.wert);
    const aufSeite = new Set(zahlenIn(seite.text));
    if (zahlen.length === 0 || !zahlen.every((zahl) => aufSeite.has(zahl))) return [];
    const schluessel = vergleichbar(z.wert);
    if (schon.has(schluessel)) return [];
    schon.add(schluessel);
    return [
      { wert: z.wert.trim(), bedeutung: z.bedeutung.trim(), fundstelle: `S. ${String(seite.nr)}`, dokument: dokument.dateiname, gestrichen: false },
    ];
  });
  return [...bisher, ...neu];
}

/** Was die Exakt-Werte eines Themas ausmacht: die Eingabe der Person und die Vorschläge von Turny. */
export interface ExaktWerteDesThemas {
  exaktWerte: string;
  exaktVorschlaege: ExaktVorschlag[];
}

/** Die Zahlen, die die Prüfung einer Frage durchlässt: die Eingabe der Person und jeder nicht gestrichene Vorschlag. */
export function exaktWerteFuerPruefung(t: ExaktWerteDesThemas): string {
  return [t.exaktWerte, ...t.exaktVorschlaege.filter((v) => !v.gestrichen).map((v) => v.wert)].join("\n");
}

/**
 * Die Exakt-Werte im Rahmen für Turny: jede Zeile oder jeder Teil nach Semikolon der Eingabe, der Ziffern enthält, dann
 * jeder nicht gestrichene Vorschlag mit seiner Bedeutung. Eine Umschreibung ohne Ziffern fehlt: Turny soll nur Zahlen
 * als exakt behandeln, die die Person gesehen und stehen gelassen hat. Leerer Text: keine Exakt-Werte.
 */
export function exaktWerteFuerTurny(t: ExaktWerteDesThemas): string {
  const eigene = t.exaktWerte
    .split(/[\n;]/)
    .map((teil) => teil.trim())
    .filter((teil) => /\d/.test(teil));
  const vorgeschlagen = t.exaktVorschlaege.filter((v) => !v.gestrichen).map((v) => `${v.wert} (${v.bedeutung})`);
  return [...eigene, ...vorgeschlagen].join("; ");
}

/**
 * Ticket 437, entschieden am 23.12.2026 vom Gründer: Was Turny bei Zahlen abfragt, in Fragen und auf Karteikarten. `ort`
 * nennt, wo die erwartete Antwort steht, im Akkusativ. Schaltet die Person "Zahlen nur im Zusammenhang abfragen" aus,
 * fehlen die Regeln im Auftrag (Ticket 419).
 */
export function zahlenRegeln(ort: "einen Bewertungspunkt" | "die Antwort"): string {
  return `Zahlen:
- Für sich allein fragst du nur eine Zahl ab, die im Rahmen unter Exakt-Werte steht.
- Bei jeder anderen Zahl fragst du das Konzept ab, zu dem sie beiträgt. In ${ort} kommt sie nur, wenn sie für das Verständnis des Konzepts wichtig ist oder es von einem anderen Konzept abgrenzt. Schreib dann dazu, warum sie gilt, was aus ihr folgt oder was sie abgrenzt.
- Eine Zahl im Zusammenhang gilt als richtig, solange die Abweichung die Aussage nicht ändert. Schreib diese Grenze in Klammern hinter die Zahl. Wie eng sie ist, hängt von der Zahl ab: Beim pH im Blut ist schon eine kleine Abweichung tödlich.
- Ein Fall darf Zahlen vorgeben, die die Person deutet.
- Schreib jede Zahl in Ziffern: "3 Monate".
Beispiel: "Ein Kalium über 6,5 mmol/l (6 bis 7 gilt) ist gefährlich, weil es die Erregungsleitung im Herzen stört."`;
}
