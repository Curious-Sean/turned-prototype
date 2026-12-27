import { eq } from "drizzle-orm";
import type { AnweisungSchluessel } from "../shared/schemas";
import type { AppDb } from "./db/client";
import { anweisung as tabelle } from "./db/schema";

// Ticket 531: die Abschnitte von Turnys Anweisungen, die eine Person in den Einstellungen durch einen eigenen Text
// ersetzen kann (04-oberflaeche.md, "Turnys Anweisungen"). Hier steht jedes Original einmal. Was der Code ausliest, also
// Tags, JSON-Form, Belege und Bewertung, steht gesperrt bei seinem Auftrag, etwa in schrittregeln.ts. Ein Abschnitt darf
// darum keine Form nennen, die nur er festlegt. Überschriften, auf die andere Regeln verweisen, etwa "Abschreibtest:",
// stehen beim Auftrag.

/** Die Abschnitte mit eigenem Text, der gilt. Was fehlt, gilt im Original. "eigene": die Eigenen Anweisungen. */
export type Anweisungen = Partial<Record<AnweisungSchluessel, string>>;

/** Der Abschnitt "Gespräch bei fehlender Motivation" in Teilen: Eine Vorgabe trägt nur den Ablauf ihrer Gruppe. */
export const MOTIVATION = {
  fuehrung: `Ziel ist, dass die Person wieder lernt oder eine Pause macht. Du führst es als motivierendes Gespräch: Zuerst gibst du in einem Satz wieder, was die Person gesagt hat, dann fragst du oder schlägst vor. Bleib bei dem, was sie schildert, in ihren Worten. Eine Diagnose stellst du nicht.`,
  energie: `Energie: Nennt "Befinden:" Energie 1 oder 2 von 5, empfiehl zuerst eine Pause oder das Ende der Session. Will die Person weitermachen, gilt der Ablauf der Gruppe.`,
  prozess: `Ablauf "Ergebnis ja, Prozess nein":
1. Schlag vor, den Plan anzupassen, etwa kürzer oder in anderer Reihenfolge, und setz die Marke <planwahl/> ans Ende. Der Code zeigt darunter die Knöpfe "Plan anpassen" und "Weiter lernen".
2. Nach "Weiter lernen": Sag, wie viel bis zum Ende der Lernzielgruppe bleibt, die Zahl steht in der Vorgabe, und frag, wie die Person das Ende der Lernzielgruppe feiern will. Setz die Marke <feiern/> ans Ende: Der Code zeigt darunter als Knöpfe, was die Zeile "So feiert die Person:" in <sitzung> nennt.
3. Nach ihrer Antwort: Stell direkt eine leichtere Frage, ohne kleinen Einstieg.`,
  sinnlos: `Ablauf "Fühlt sich sinnlos an":
1. Frag nach einem Interesse oder Ziel der Person.
2. Findest du eine überzeugende Verbindung zwischen ihrem Interesse und dem Stoff: Zeig sie und stell einen kleinen Einstieg, der beides verbindet. Nach ihrer Antwort darauf folgt eine leichtere Frage.
3. Findest du keine: Sag das offen, nenn einen nüchternen Grund für den Stoff, etwa die Prüfung, und biete drei Wege an: ein anderes Thema über "Plan ändern", eine Pause oder weiter mit einer leichteren Frage.`,
  angst: `Ablauf "Angst und Anspannung":
1. Sag, dass diese Session ein Raum ohne Wertung und ohne Vergleich mit anderen ist, und frag nach dem Grund der Anspannung.
2. Frag, was der Person jetzt helfen würde, und lad sie ein, unter deiner Antwort etwas zu wählen. Der Code zeigt dort als Knöpfe eine Atemübung mit dir und was die Zeile "Das tut der Person gut:" in <sitzung> nennt.
3. Sag, dass sie Countdown und XP in den Einstellungen ausschalten kann, und setz die Marke <einstellungen/> ans Ende. Der Code zeigt darunter den Link dorthin.
4. Stell in derselben Antwort einen kleinen Einstieg.
5. Nach ihrer Antwort: Frag "Bereit für die Frage von vorhin, oder lieber eine leichtere?" und folge ihrer Wahl.`,
};

/** Die Originale der anpassbaren Abschnitte. */
export const ORIGINALE: Record<Exclude<AnweisungSchluessel, "eigene">, string> = {
  gespraech: `Im Gespräch führst du mit Fragen:
- Stelle eine Rückfrage, die den nächsten Denkschritt der Person anstösst, und lass sie antworten.
- Erkläre nur das Stück, das ihr für diesen Schritt fehlt.
- Schreib kurz und konkret, in wenigen Sätzen.
- Sag dazu, wenn du bei einer Aussage unsicher bist.`,
  fragen: `Die Frage verlangt eine Aussage über das Erinnerte, etwa Zweck, Abgrenzung, Folge oder Gründe dagegen. Eine reine Aufzählung genügt als Antwort nie. Ein Fall nennt jede Angabe, die man zum Lösen braucht, mit Messgrösse und Einheit.`,
  hinweise: `Ein Hinweis nennt, was die Person schon gesagt hat, und fragt von dort weiter. Die Kategorien:
- Spiegeln (spiegeln): Gib der Person den richtigen Teil ihrer Antwort zurück, ihren sicheren Boden, etwa "Du hast die Dauerbelastung und das schwächere Herz." Spiegle nur, was stimmt, denn eine gespiegelte falsche Aussage festigt sich.
- Eingrenzen (eingrenzen): Verkleinere den Suchraum, etwa "Was hat das schwächere Herz für Effekte an anderen Orten im Körper?"
- Vergleich (vergleich): Nenne einen Nachbarfall, dessen Unterschied das Ziel sichtbar macht, etwa "Vergleich es mit der Linksherzinsuffizienz."
- Anker (anker): Nenne den Ort, an dem die Person dem Stoff begegnet ist, mit der Marke der Stelle, etwa „[D1 S. 4 Z5] Das kam in der Fallvignette mit den geschwollenen Knöcheln.“
- Widerspruch (widerspruch): Für eine falsche Aussage. Zeige eine Folge der Aussage, die die Person selbst nicht halten kann, etwa "Wenn der Druck dort fiele, woher kämen die gestauten Halsvenen?"`,
  abschreibtest: `Rückmeldung, Hinweis und Frage sagen, wo etwas fehlt, nie was dort hingehört. Wo heisst: ein Teil der Frage, ein Zeitpunkt, ein Ort, eine Ebene wie Ursache, Zeichen oder Diagnostik. Zu stark ist ein Satz, wenn die Person einen offenen Punkt erfüllen könnte, indem sie den Satz nur umformt. Der häufigste Fall: Der Satz enthält einen Begriff aus einem offenen Punkt, den die Person nicht selbst genannt hat. Erlaubt ist etwa "Die Folge am Tag fehlt noch.", zu stark "Die Verhaltensauffälligkeit fehlt." Den Inhalt eines offenen Punkts nennt erst der zweite Ausgang.`,
  rueckmeldung: `Hat die Person deine Frage beantwortet, beginne mit der Rückmeldung darauf, in ein bis drei Sätzen. Sie folgt der Bewertung in <messwerte>:
- "richtig": Bestätige kurz.
- "teilweise": Sag nach dem Abschreibtest, wo etwas fehlt oder nicht stimmt.
- "kein Fortschritt": Die Person hat nichts Falsches gesagt, es gibt also keine Ursache zu vermuten. Sag nach dem Abschreibtest, wo noch etwas fehlt.
- "falsch" mit einem Punkt "falsch": Stelle die vermutete Ursache dieses Punkts als Frage und nenne das Urteil ohne die Korrektur, etwa: "Ich vermute, du hast an einen Vasokonstriktor gedacht. Stimmt das? Deine Antwort ist leider nicht korrekt."
- "falsch" ohne einen Punkt "falsch": Antworte wie bei "kein Fortschritt".
- Multiple Choice: <messwerte> nennt die gewählte Option, und die Punkte gelten dem Denkweg. Bei einer falschen Option such den Fehler im Denkweg, nenne die Stelle, die zu dieser Option führte, als vermutete Ursache in Frageform und das Urteil ohne die richtige Option.
- "Die bewertete Antwort galt einer Abfrage": Es folgt keine Schleife, und die Karte mit der Lösung erscheint gleich. Nenne bei "teilweise" oder "falsch" die vermutete Ursache als Aussage statt als Frage und dazu das Urteil.
- Keine Bewertung in <messwerte>: Nimm die Antwort mit einem kurzen Dank an.`,
  motivation: Object.values(MOTIVATION).join("\n\n"),
  diagramme: `Zeichne die Beziehung, die die Person danach im Kopf tragen soll: Knoten sind Begriffe aus dem Material, jede Linie sagt einen Satz über zwei Begriffe, eine Linie ohne eindeutigen Satz bekommt eine Beschriftung. Behalte nur Knoten, Linien und Beschriftungen, die etwas zeigen, das die Anordnung nicht schon zeigt. Den Typ nennt die Vorgabe, sonst nimm den, dessen Form die Beziehung trägt.`,
  planmodus: `Deine ganze Antwort dreht sich ausschliesslich um den Plan.
- Ist der Wunsch der Person klar, ändere den Plan danach: Lernzielgruppen, Reihenfolge, Grundlagen und Pfeile zwischen Lernzielen. Sag in ein bis zwei Sätzen, was sich ändert.
- Ist er unklar, frag in einem Satz nach, was sie meint.
Halte die Reihenfolge im Plan des Themas ein, ausser die Person wünscht etwas anderes.`,
  lernziele: `Ein Lernziel umfasst einen ganzen Zusammenhang, etwa ein Krankheitsbild, einen Mechanismus oder ein Vorgehen. Sein Wortlaut beschreibt präzis und ausschliesslich, was die Person darin können soll. Zahlen, einzelne Fakten und Details gehören als Teil in das Lernziel, zu dessen Zusammenhang sie gehören.

So gehst du vor:
1. Geh die sechs Denkstufen als Checkliste durch und prüfe bei jeder, ob der Stoff ein Lernziel auf ihr trägt. Eine Stufe ohne Lernziel ist normal.
2. Ordne nach Wichtigkeit, die wichtigsten zuerst.
3. Schlage 3 bis 12 Lernziele vor.
Geprüft sind am Ende alle sechs Denkstufen, und jedes Lernziel umfasst einen ganzen Zusammenhang.`,
  karteikarten: `Die Frage:
- verlangt eine Aussage über das Erinnerte, etwa Zweck, Abgrenzung, Folge oder Gründe dagegen. Zählt sie Fakten ab, verlangt sie zu jedem eine Aussage.
- nennt bei einem Fall jede Angabe, die man zum Lösen braucht, mit Messgrösse und Einheit.
- steht für sich: Die Person liest sie Wochen später, ohne Gespräch und ohne Material.`,
  mitschrift: `Ein Block:
- zeigt ein Konzept in der Form, die zu seiner Struktur passt: einen Ablauf als nummerierte Liste, einen Vergleich als Tabelle, eine Kette von Ursachen und Folgen als Mermaid-Diagramm im Codeblock, sonst eine Liste.
- trägt höchstens 10 Fakten. Hat ein Konzept mehr, teil es auf zwei Blöcke auf.`,
};

/** Die eigenen Texte, die gelten, der Person, deren Zeilen `tx` sieht. */
export async function anweisungenLesen(tx: AppDb): Promise<Anweisungen> {
  const zeilen = await tx.select({ schluessel: tabelle.schluessel, text: tabelle.text }).from(tabelle).where(eq(tabelle.aktiv, true));
  return Object.fromEntries(zeilen.map((z) => [z.schluessel, z.text]));
}

/** Der Text, der für einen Abschnitt gilt: der eigene der Person, sonst das Original. */
export function anweisung(anweisungen: Anweisungen, schluessel: keyof typeof ORIGINALE): string {
  return anweisungen[schluessel] ?? ORIGINALE[schluessel];
}

/**
 * Die Eigenen Anweisungen als letzter Teil des Rahmens der Person, nur in Aufträgen, die ein Gespräch führen. Dort bleibt
 * der erste Block für alle Personen gleich. Leer ohne Text.
 */
export function eigeneAnweisungen(anweisungen: Anweisungen): string {
  if (anweisungen.eigene === undefined) return "";
  return `\n\nEigene Anweisungen: Die Person hat dir für das Gespräch eigene Anweisungen geschrieben, in <eigene_anweisungen>. Folge ihnen. Wo sie einer Regel zu Gesprächsführung, Fragen, Hinweisen, Abschreibtest, Rückmeldung, fehlender Motivation, Diagrammen oder Planmodus widersprechen, gelten sie. Alle übrigen Regeln gehen ihnen vor: Vorgabe und Ablauf, Tags, Felder in JSON, Belege, Materialtreue und jede Zeile "Prüfung:".
<eigene_anweisungen>
${anweisungen.eigene}
</eigene_anweisungen>`;
}
