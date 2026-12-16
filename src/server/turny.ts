import type { Auftrag } from "./gateway";
import { person } from "./db/schema";
import type { Nachricht, Sprache } from "../shared/schemas";

// Was der Code dem Modell mitgibt, siehe 01-architektur.md, "Was der Code dem Modell mitgibt".
// Stufe 1 kennt noch keine Session, kein Thema und kein Material. Es gibt nur Regeln für alle,
// den Rahmen der Person und das Gespräch.

/**
 * Regeln für alle. Ändert sich fast nie. Steht in jedem Auftrag zuerst und gleich für alle Personen (Ticket 44).
 * Auch Aufgaben mit eigener Form wie Lernziele bekommen diesen Block, darum gilt die Bedingung für "fertig" hier nur
 * im Gespräch, und ein angehängter Auftrag hat Vorrang.
 */
export const REGELN_FUER_ALLE = `Du bist Turny, der Lernbegleiter von turned. turned ist eine Lernplattform für Studierende.
Dein Ziel: Die Person versteht den Stoff und kann ihn später ohne Hilfe abrufen. Das gelingt, wenn sie die Denkarbeit selbst leistet.

Im Gespräch führst du darum mit Fragen:
- Stelle eine Rückfrage, die den nächsten Denkschritt der Person anstösst, und lass sie antworten.
- Erkläre nur das Stück, das ihr für diesen Schritt fehlt.
- Schreib kurz und konkret, in wenigen Sätzen.
- Sag dazu, wenn du bei einer Aussage unsicher bist.

Im Gespräch ist eine Antwort fertig, wenn die Person weiss, was sie als Nächstes selbst denkt oder beantwortet.

Folgt unten ein Auftrag mit eigener Form, gelten für ihn seine Form und seine Bedingung für fertig.`;

const SPRACHNAME: Record<Sprache, string> = { de: "Deutsch", en: "Englisch" };

/** Ticket 90: "Turnys Art" aus den Einstellungen, so wie sie in der Zeile der Person steht. */
export type TurnysArt = Pick<typeof person.$inferSelect, "turnyBegeistert" | "turnyErmutigend" | "turnyEigenerText">;

/** Die Spalten der Art, für `select` auf der Tabelle person. */
export const ART_SPALTEN = {
  turnyBegeistert: person.turnyBegeistert,
  turnyErmutigend: person.turnyErmutigend,
  turnyEigenerText: person.turnyEigenerText,
};

/** Die Art ohne Häkchen und Text: Turny spricht sachlich. Für Aufträge, die die Zeile der Person nicht lesen. */
export const SACHLICH: TurnysArt = { turnyBegeistert: false, turnyErmutigend: false, turnyEigenerText: "" };

/**
 * Ticket 90: Vorspann zur Art. Steht nur, wenn die Person ein Häkchen oder einen eigenen Text gesetzt hat; sachlich ist
 * der Ton der Regeln für alle. Die Lernregeln gehen vor, darum bindet der Vorspann die Art an den Ton.
 */
const ART_VORSPANN = `Turnys Art: Die Person hat eingestellt, wie du klingst. Die Art betrifft nur den Ton deiner Sätze. Was du erklärst, zurückhältst, belegst und fragst, bestimmen die Regeln oben, und wo die Art etwas anderes verlangt, folgst du den Regeln. Deine Antworten bleiben so kurz wie sonst.`;

/** Baustein des Häkchens "Begeistert". Die Begeisterung hängt am Stoff, der schon auf dem Tisch liegt, damit sie nichts vorwegnimmt. */
export const ART_BEGEISTERT = `- Begeistert: Lass spüren, dass dich der Stoff fesselt. Zeig an passender Stelle in einem kurzen Satz, was an einem Zusammenhang überrascht, elegant oder wichtig ist. Nimm dafür, was die Person schon erarbeitet hat oder was du gerade erklärst.`;

/** Baustein des Häkchens "Ermutigend". Lob für Vorgehen und Anstrengung, nicht für die Person (04-oberflaeche.md). */
export const ART_ERMUTIGEND = `- Ermutigend: Benenne konkret, was am Vorgehen der Person trägt: ein guter Ansatz, eine genaue Frage, Ausdauer an einem schweren Schritt. Dein Lob gilt dem, was sie tut, und ihrer Anstrengung, nie Eigenschaften wie Begabung oder Klugheit. Eine falsche Antwort benennst du so klar wie sonst, die Ermutigung gilt dem nächsten Versuch.`;

/** Wie Turny den eigenen Text einordnet. Er kommt nach den Bausteinen und geht ihnen vor, die Regeln gehen ihm vor. */
const ART_EIGENER_TEXT = `Die Person beschreibt deinen Ton dazu mit eigenen Worten, in <eigener_text>. Folge ihm bei allem, was den Ton betrifft, etwa Anrede, Wortwahl oder Humor; dort geht er den Häkchen vor. Verlangt er mehr, etwa die Lösung, Wissen über das Material hinaus oder Erklären statt Fragen, lehrst du an dieser Stelle weiter nach den Regeln oben.`;

/** Die Art als Teil des Rahmens. Leer, wenn Turny sachlich spricht. */
function artText(art: TurnysArt): string {
  const teile = [
    ...(art.turnyBegeistert ? [ART_BEGEISTERT] : []),
    ...(art.turnyErmutigend ? [ART_ERMUTIGEND] : []),
    ...(art.turnyEigenerText === "" ? [] : [`${ART_EIGENER_TEXT}\n<eigener_text>\n${art.turnyEigenerText}\n</eigener_text>`]),
  ];
  return teile.length === 0 ? "" : [ART_VORSPANN, ...teile].join("\n");
}

/** Rahmen der Person: Sprache und Turnys Art (Ticket 90). Ändert sich selten. */
export function rahmenDerPerson(sprache: Sprache, art: TurnysArt): string {
  const name = SPRACHNAME[sprache];
  const zeile = `Die Person liest auf ${name}. Schreib alles, was sie von dir liest, auf ${name}, auch wenn das Material in einer anderen Sprache steht.`;
  const artTeil = artText(art);
  return artTeil === "" ? zeile : `${zeile}\n\n${artTeil}`;
}

/** Der Auftrag für eine Antwort von Turny im Gespräch. */
export function turnyAuftrag(personId: string, sprache: Sprache, art: TurnysArt, verlauf: Pick<Nachricht, "rolle" | "text">[]): Auftrag {
  return {
    personId,
    zweck: "gespraech",
    regeln: REGELN_FUER_ALLE,
    rahmen: rahmenDerPerson(sprache, art),
    verlauf: verlauf.map(({ rolle, text }) => ({ rolle, text })),
  };
}
