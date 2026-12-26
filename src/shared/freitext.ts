// Ticket 323: Eine Suchanfrage ist Freitext, darin stehen wahlweise Wortfolgen in Anführungszeichen, etwa
// `Herzinsuffizienz "NYHA III"`. Der freie Teil ordnet, jede Wortfolge in Anführungszeichen muss genau so vorkommen.
// Gilt auf der Übersicht (lernsuche.ts), in der Suche der Seitenleiste (Seitenleiste.tsx) und für Dokumente (suche.ts).

/** Eine Anfrage, zerlegt in freien Text und die Wortfolgen in Anführungszeichen. */
export interface Anfrage {
  /** Der Text ausserhalb der Anführungszeichen. Ein Anführungszeichen ohne Gegenstück gilt als freier Text. */
  frei: string;
  /** Die Wortfolgen in Anführungszeichen, ohne leere, Zeichen für Zeichen wie geschrieben, mit allen Leerzeichen (Ticket 363). */
  genau: string[];
}

/** Gerade und typografische Anführungszeichen, wie Tastaturen und Autokorrektur sie setzen. */
const ZEICHEN = `"“”„«»`;
const PHRASE = new RegExp(`[${ZEICHEN}]([^${ZEICHEN}]*)[${ZEICHEN}]`, "gu");

export function anfrageZerlegen(anfrage: string): Anfrage {
  const genau: string[] = [];
  const frei = anfrage.replace(PHRASE, (_, innen: string) => {
    // Ticket 363: Die Wortfolge bleibt genau so, wie sie geschrieben ist, auch mit Leerzeichen.
    if (innen !== "") genau.push(innen);
    return " ";
  });
  return {
    frei: frei
      .replace(new RegExp(`[${ZEICHEN}]`, "gu"), " ")
      .replace(/\s+/g, " ")
      .trim(),
    genau,
  };
}

/** Die ganze Anfrage ohne Anführungszeichen, für die Ranglisten der Dokumentsuche und für Jev. */
export function ohneAnfuehrungszeichen(a: Anfrage): string {
  return [a.frei, ...a.genau.map((p) => p.replace(/\s+/g, " ").trim())].filter((x) => x !== "").join(" ");
}

/**
 * Füllwörter, die in einem Satz wie "Ich will die Herzinsuffizienz nach NYHA lernen" stehen, aber nichts über den Inhalt
 * sagen. Ohne sie fände der Satz alles, worin "will" oder "die" steht. Deutsch und Englisch wie die Oberfläche.
 */
const FUELLWOERTER = new Set(
  (
    "ich mich mir mein meine meinen meinem meiner du dich dir dein deine wir uns unser er sie es ihr ihm ihn man " +
    "der die das den dem des ein eine einen einem einer eines kein keine keinen " +
    "und oder aber auch noch nur schon mal doch ja nein nicht nichts etwas alles alle allem viel mehr sehr gerne gern bitte " +
    "ist sind war waren bin bist sein habe hat haben hatte wird werden wurde kann können konnte soll sollte sollen " +
    "will willst wollen möchte möchten möchtest muss musst müssen darf brauche brauchst " +
    "mit von vom für zum zur bei beim aus auf an am im in ins nach über unter vor zu zwischen durch gegen ohne um " +
    "was wie wo wer wann warum welche welcher welches dass ob wenn als so dann denn weil " +
    "lernen lerne lernt üben übe wiederholen wiederhole verstehen verstehe wissen weiss weiß thema themen heute nächste nächstes " +
    "the a an and or but of to in on at for with about from by is are was be have has do does i me my we you " +
    "want wants need learn study review understand what how why which that this these those"
  ).split(" "),
);

/**
 * Die Wörter des freien Teils, die etwas über den Inhalt sagen: klein geschrieben, ohne Füllwörter und ohne einzelne
 * Zeichen. Besteht der freie Teil nur aus solchen, bleiben seine Wörter, damit "K" oder "die" beim Tippen etwas findet.
 */
export function suchwoerter(frei: string): string[] {
  const alle = [
    ...new Set(frei.toLocaleLowerCase("de").match(/[\p{L}\p{N}]+/gu) ?? []),
  ];
  const tragend = alle.filter((w) => w.length > 1 && !FUELLWOERTER.has(w));
  return tragend.length > 0 ? tragend : alle;
}

/** Regex-Sonderzeichen maskiert. */
function maskiert(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Sucht eine Wortfolge in Anführungszeichen genau so, wie sie geschrieben ist: Zeichen für Zeichen, mit Gross- und
 * Kleinschreibung und mit Leerzeichen, auch mitten in einem Wort. "Herz" findet "Herzinsuffizienz", nicht "herz".
 * "Herz " findet nur "Herz" mit einem Leerzeichen danach (entschieden am 21.12.2026 vom Gründer, Ticket 363).
 */
export function genauMuster(phrase: string): RegExp {
  return new RegExp(maskiert(phrase), "u");
}

/**
 * Die Stelle im Text, an der die Anfrage zuerst passt: die erste Wortfolge in Anführungszeichen, sonst das erste Wort
 * des freien Teils, auch als Teil eines Worts. Ohne Fund null.
 */
export function ersteStelle(
  text: string,
  a: Anfrage,
): { von: number; bis: number } | null {
  for (const phrase of a.genau) {
    const m = genauMuster(phrase).exec(text);
    if (m) return { von: m.index, bis: m.index + m[0].length };
  }
  const klein = text.toLocaleLowerCase("de");
  let beste: { von: number; bis: number } | null = null;
  for (const w of suchwoerter(a.frei)) {
    const i = klein.indexOf(w);
    if (i >= 0 && (beste === null || i < beste.von))
      beste = { von: i, bis: i + w.length };
  }
  return beste;
}

/**
 * Wie gut ein Text zur Anfrage passt: null, wenn eine Wortfolge in Anführungszeichen fehlt oder kein Wort des freien
 * Teils vorkommt. Sonst die Zahl der Wörter des freien Teils, die im Text stehen, auch als Teil eines Worts. Ohne freien
 * Teil reicht, dass alle Wortfolgen vorkommen.
 */
export function passung(text: string, a: Anfrage): number | null {
  if (!a.genau.every((p) => genauMuster(p).test(text))) return null;
  const woerter = suchwoerter(a.frei);
  const klein = text.toLocaleLowerCase("de");
  const gefunden = woerter.filter((w) => klein.includes(w)).length;
  if (gefunden === 0 && a.genau.length === 0) return null;
  return gefunden;
}

/**
 * Ob ein Dateiname zur Anfrage passt: jedes Wort des freien Teils steht darin, auch als Teil eines Worts, und jede
 * Wortfolge in Anführungszeichen genau so. Wie `nachNamenSuchen` auf dem Server, damit Zahl und Liste übereinstimmen.
 */
export function imNamen(name: string, anfrage: string): boolean {
  const a = anfrageZerlegen(anfrage);
  const klein = name.toLocaleLowerCase("de");
  const woerter = suchwoerter(a.frei);
  if (woerter.length === 0 && a.genau.length === 0) return false;
  return (
    woerter.every((w) => klein.includes(w)) &&
    a.genau.every((p) => genauMuster(p).test(name))
  );
}
