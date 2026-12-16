import { antwortZerlegen, belegteAbschnitte, type Beleg } from "../shared/antwort";
import type { Fundstellenpruefung, Quellenurteil } from "../shared/schemas";
import { zeilenBereich } from "../shared/seitentext";
import { kernwortAnteil, TREFFER_AB } from "./fragepruefung";

// Quellenprüfung, Ticket 21. Siehe 01-architektur.md, "Code und Hooks": Nennt Turny einen Fakt mit Fundstelle, prüft
// der Code die Stelle im Seitentext, mit denselben Kernwörtern wie die Prüfung einer Frage vor der Anzeige.

/** Eine Seite des Materials der Session, mit dem Kürzel ihres Dokuments. */
export interface Pruefseite {
  dokument: string;
  nr: number;
  text: string;
  /** Die Zeitmarken auf der Seite eines Transkripts mit ihrer Stelle im Text. Leer bei PDF und Text. */
  zeitmarken: { zeitmarke: string; stelle: number }[];
}

/** Wo die Prüfung läuft, für das Protokoll der Tokens, falls der Entscheider ein Modell ruft. */
export interface Pruefort {
  personId: string;
  sessionId: string;
}

/** Was der Entscheider zu einem unklaren Treffer bekommt. */
export interface Fundstellenfall extends Pruefort {
  /** Turnys Aussage, der Satz an der Marke, siehe `BelegteAussage`. */
  aussage: string;
  /** Die Fundstelle, die Turny nennt, mit ihrem Seitentext. `text` null: Die Seite gibt es im Material nicht. */
  genannt: { beleg: Beleg; text: string | null };
  /** Die Seite, auf der die Kernwörter der Aussage am besten stehen, wenn es eine andere gibt. Sonst null. */
  kandidat: { beleg: Beleg; text: string } | null;
}

/**
 * Die Schnittstelle zum Entscheider für "Fundstelle prüfen" (01-architektur.md, "Entscheidungen und Klassen"). Gebaut
 * wie `Entscheider.einordnen` aus Ticket 19: ein Aufruf pro Fall, Konfidenz null, wenn die Umsetzung keine meldet.
 * Ein Entscheider, der auch diese Methode hat, passt hier ohne Umbau. Sagt er "andere_seite", gilt der Kandidat.
 */
export interface FundstellenEntscheider {
  fundstellePruefen: (fall: Fundstellenfall) => Promise<{ urteil: Quellenurteil; konfidenz: number | null }>;
}

export interface Quellengrundlage {
  seiten: Pruefseite[];
  /** null: Kein Entscheider ist angeschlossen, auch bei unklarem Treffer entscheidet der Code. */
  entscheider: FundstellenEntscheider | null;
  ort: Pruefort;
}

/**
 * Ab diesem Anteil der Kernwörter auf der genannten Seite ist ein Treffer unklar, bis `TREFFER_AB` ist er klar.
 * Startwert ohne Evidenz, wie die Schwellen des Entscheiders (01-architektur.md, "Was über Jev bekannt ist").
 */
export const UNKLAR_AB = 0.25;

/**
 * Prüft jede Fundstelle in Turnys Text, in der Reihenfolge von `belegteAbschnitte`. Nennt die Marke Zeilen, die es
 * nicht gibt, oder eine Seite, die es nicht gibt, ist die Stelle unklar (Ticket 132). Stehen die Kernwörter der Aussage
 * in den genannten Zeilen oder auf der genannten Seite, ist sie gestützt. Stehen sie dort kaum, aber auf einer anderen Seite, gilt "andere Seite",
 * sonst "nicht gestützt". Nur dazwischen, bei unklarem Treffer, fragt der Code den Entscheider. Ohne Entscheider gilt
 * dort dieselbe Regel wie bei einem Bewertungspunkt: ohne Treffer nicht gestützt.
 */
export async function quellenPruefen(text: string, grundlage: Quellengrundlage): Promise<Fundstellenpruefung[]> {
  const ergebnis: Fundstellenpruefung[] = [];
  for (const { aussage, beleg } of belegteAbschnitte(antwortZerlegen(text))) {
    ergebnis.push(await stellePruefen(aussage, beleg, grundlage));
  }
  return ergebnis;
}

/** Die Seite, auf die ein Beleg zeigt. Eine Zeitmarke führt auf die Seite, auf der sie steht. */
function seiteZu(seiten: Pruefseite[], beleg: Beleg): Pruefseite | undefined {
  return seiten.find(
    (s) =>
      s.dokument === beleg.dokument &&
      (beleg.seite === null ? s.zeitmarken.some((z) => z.zeitmarke === beleg.zeitmarke) : s.nr === beleg.seite),
  );
}

/**
 * Der Text der Seite, auf die ein Beleg zeigt, für die Prüfung einer Frage. null: Es gibt die Seite nicht, oder die
 * Marke nennt Zeilen, die es auf ihr nicht gibt (Ticket 132).
 */
export function stelleLesen(seiten: Pruefseite[], beleg: Beleg): string | null {
  const s = seiteZu(seiten, beleg);
  if (!s || (beleg.zeilen && !zeilenBereich(s.text, beleg.zeilen))) return null;
  return s.text;
}

async function stellePruefen(aussage: string, beleg: Beleg, grundlage: Quellengrundlage): Promise<Fundstellenpruefung> {
  const { seiten, entscheider, ort } = grundlage;
  const genannt = seiteZu(seiten, beleg);
  if (beleg.zeilen) {
    const bereich = genannt && zeilenBereich(genannt.text, beleg.zeilen);
    if (!bereich) return { urteil: "stelle_unklar", stelle: null };
    const inZeilen = kernwortAnteil(aussage, genannt.text.slice(bereich.von, bereich.bis)) ?? 1;
    if (inZeilen >= TREFFER_AB) return { urteil: "gestuetzt", stelle: null };
  }
  const anteil = genannt ? (kernwortAnteil(aussage, genannt.text) ?? 1) : 0;
  if (anteil >= TREFFER_AB) return { urteil: "gestuetzt", stelle: null };
  const kandidat = besteAndereSeite(aussage, seiten, genannt);
  const nachCode: Fundstellenpruefung = kandidat
    ? { urteil: "andere_seite", stelle: belegDer(kandidat) }
    : { urteil: "nicht_gestuetzt", stelle: null };
  if (anteil < UNKLAR_AB || !entscheider) return nachCode;
  try {
    const { urteil } = await entscheider.fundstellePruefen({
      ...ort,
      aussage,
      genannt: { beleg, text: genannt?.text ?? null },
      kandidat: kandidat && { beleg: belegDer(kandidat), text: kandidat.text },
    });
    return urteil === "andere_seite" ? nachCode : { urteil, stelle: null };
  } catch (fehler) {
    // Turnys Antwort steht schon. Ein Fehler des Entscheiders, auch ein erreichtes Kostenlimit, hält sie nicht auf.
    console.warn("Fundstelle ohne Entscheider geprüft, er scheiterte:", fehler);
    return nachCode;
  }
}

/** Die andere Seite mit dem grössten Anteil der Kernwörter, wenn er ein Treffer ist. Bei Gleichstand die erste. */
function besteAndereSeite(aussage: string, seiten: Pruefseite[], ausser: Pruefseite | undefined): Pruefseite | null {
  let beste: Pruefseite | null = null;
  let besterAnteil = TREFFER_AB;
  for (const s of seiten) {
    if (s === ausser) continue;
    const a = kernwortAnteil(aussage, s.text) ?? 0;
    if (a > besterAnteil || (a === besterAnteil && beste === null)) {
      beste = s;
      besterAnteil = a;
    }
  }
  return beste;
}

/** Der Beleg einer Seite. Im Transkript ihre erste Zeitmarke, wie Turny sie nennen würde. */
function belegDer(s: Pruefseite): Beleg {
  const zeitmarke = s.zeitmarken[0]?.zeitmarke;
  return zeitmarke === undefined ? { dokument: s.dokument, seite: s.nr, zeitmarke: null } : { dokument: s.dokument, seite: null, zeitmarke };
}
