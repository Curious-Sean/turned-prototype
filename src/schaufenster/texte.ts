import type { Sprache } from "../shared/schemas";
import { de } from "../shared/woerterbuch/de";
import { en } from "../shared/woerterbuch/en";
import type { Schluessel } from "../shared/woerterbuch";

/** Texte, die nur im Schaufenster vorkommen. */
export const TEXTE = {
  de: {
    nichtVerfuegbar: "In der Demo nicht verfügbar",
    keineDateien: "In der Demo kannst du keine eigenen Dateien hochladen. Die Beispiel-PDFs zum Brotbacken liegen bereit.",
    nurBrotLagern: "In der Demo gibt es nur die Session zu „Brot lagern“. Sie startet jetzt.",
    ordner: "Kochen und Backen",
    nurEinThema: "In der Demo gibt es nur ein Thema.",
    weissNicht: "Tippe auf „Weiss nicht“. Dann beginnt Turny ganz vorne.",
    ende: "Hier endet das aufgezeichnete Gespräch. Öffne das Pomodoro oben und schliess die Session ab.",
    zuFrueh: "Beantworte zuerst Turnys Fragen, dann kannst du abschliessen.",
  },
  en: {
    nichtVerfuegbar: "Not available in the demo",
    keineDateien: "You cannot upload your own files in the demo. The sample PDFs on baking bread are ready to use.",
    nurBrotLagern: "The demo only has the session on “Storing bread”. It starts now.",
    ordner: "Cooking and baking",
    nurEinThema: "The demo only has one topic.",
    weissNicht: "Tap “Don't know”. Then Turny starts from the beginning.",
    ende: "The recorded conversation ends here. Open the Pomodoro at the top and finish the session.",
    zuFrueh: "Answer Turny's questions first, then you can finish the session.",
  },
} satisfies Record<Sprache, Record<string, string>>;

/** Texte der App, die im Schaufenster anders lauten. */
const ANDERS: Record<Sprache, Partial<Record<Schluessel, string>>> = {
  de: {
    "demo.material.text": "Turny lernt mit dir aus deinem Material. Für die Demo liegen drei kurze Kapitel aus einem Buch über Sauerteigbrot bereit, die Beispiel-PDFs. Sie sind schon gewählt.",
    "demo.antwort.text": "Turny fragt zuerst, was du schon weisst. Weisst du noch nichts, ist das kein Problem.",
    "demo.antwort.regler": "",
    "demo.antwort.aufgabe": "Tippe auf „Weiss nicht“.",
    "demo.naechste.text": "Für die Demo steht deine Antwort schon im Feld, in der App schreibst du selbst. Mit dem Regler zeigst du, wie sicher du bist.",
    "demo.naechste.aufgabe": "Stell den Regler und tippe auf Senden.",
    "demo.termine.text": "Hast du eine Prüfung? Trag den Termin hier oder auf der Themenseite ein. Dann siehst du, wie viele Tage dir bleiben. Das war die Demo.",
    "upload.erklaerung": TEXTE.de.keineDateien,
    "probe.oder_eigenes": "Eigenes Material",
  },
  en: {
    "demo.material.text": "Turny learns with you from your material. For the demo, three short chapters from a book on sourdough bread are ready, the sample PDFs. They are already selected.",
    "demo.antwort.text": "Turny first asks what you already know. If you know nothing yet, that is no problem.",
    "demo.antwort.regler": "",
    "demo.antwort.aufgabe": "Tap “Don't know”.",
    "demo.naechste.text": "For the demo your answer is already in the field, in the app you write your own. The slider shows how sure you are.",
    "demo.naechste.aufgabe": "Set the slider and tap Send.",
    "demo.termine.text": "Do you have an exam? Enter the date here or on the topic page. Then you see how many days you have left. That was the demo.",
    "upload.erklaerung": TEXTE.en.keineDateien,
    "probe.oder_eigenes": "Your own material",
  },
};

/** Meldungen der App zu einer gescheiterten Anfrage. Im Schaufenster heisst jede davon dasselbe. */
const FEHLERTEXT = /^(turny\.(fehler|kein_schluessel)|fehler\.allgemein|(?!handyseite|session\.|leiste\.inhalte|melden|kontext|upload)[\w.]+[._]fehler)$/;

/** Ändert das Wörterbuch der App, bevor sie startet. Der Satz zur langen Wartezeit fällt weg: Hier wartet niemand. */
export function woerterbuchAnpassen(): void {
  for (const [sprache, buch] of [["de", de], ["en", en]] as const) {
    const ziel = buch as Record<string, string>;
    for (const schluessel of Object.keys(ziel)) if (FEHLERTEXT.test(schluessel)) ziel[schluessel] = `${TEXTE[sprache].nichtVerfuegbar}.`;
    Object.assign(ziel, ANDERS[sprache], { "demo.warten": "" });
  }
}
