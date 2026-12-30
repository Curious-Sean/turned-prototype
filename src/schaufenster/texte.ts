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
    keinVorschlag: "In der Demo schlägt Turny nur zu den Beispiel-PDFs Lernziele vor. Schreib hier ein eigenes.",
    weissNicht: "Tippe auf „Weiss nicht“. Dann beginnt Turny ganz vorne.",
    ende: "Hier endet das aufgezeichnete Gespräch. Öffne das Pomodoro oben und schliess die Session ab.",
    zuFrueh: "Beantworte zuerst Turnys Fragen, dann kannst du abschliessen.",
  },
  en: {
    nichtVerfuegbar: "Not available in the demo",
    keineDateien: "You cannot upload your own files in the demo. The sample PDFs on baking bread are ready to use.",
    nurBrotLagern: "The demo only has the session on “Storing bread”. It starts now.",
    ordner: "Cooking and baking",
    keinVorschlag: "In the demo Turny only suggests learning goals for the sample PDFs. Write your own here.",
    weissNicht: "Tap “Don't know”. Then Turny starts from the beginning.",
    ende: "The recorded conversation ends here. Open the Pomodoro at the top and finish the session.",
    zuFrueh: "Answer Turny's questions first, then you can finish the session.",
  },
} satisfies Record<Sprache, Record<string, string>>;

/** Texte der App, die im Schaufenster anders lauten. */
const ANDERS: Record<Sprache, Partial<Record<Schluessel, string>>> = {
  de: {
    // Im Schaufenster antwortet keine KI, darum sagt die Begrüssung etwas anderes als in der App (Ticket 689).
    "begruessung.turny": "Hallo, ich bin Turny, dein Lernbegleiter. An einem aufgezeichneten Gespräch zeige ich dir, wie Lernen mit mir abläuft.",
    "begruessung.hinweis": "In dieser Demo ist keine KI angebunden.",
    "demo.material.text": "Turny lernt mit dir aus deinem Material. Für die Demo liegen drei kurze Kapitel aus einem Buch über Sauerteigbrot bereit, die Beispiel-PDFs. Sie sind schon gewählt.",
    "demo.antwort.text": "Turny fragt zuerst, was du schon weisst. Weisst du noch nichts, ist das kein Problem.",
    "demo.antwort.regler": "",
    "demo.antwort.aufgabe": "Tippe auf „Weiss nicht“.",
    "demo.naechste.text": "Für die Demo steht deine Antwort schon im Feld, in der App schreibst du selbst. Mit dem Regler zeigst du, wie sicher du bist.",
    "demo.naechste.aufgabe": "Stell den Regler und tippe auf Senden.",
    "demo.termine.text": "Hast du eine Prüfung? Trag den Termin hier oder auf der Themenseite ein. Dann siehst du, wie viele Tage dir bleiben. Das war die Demo.",
    "upload.erklaerung": TEXTE.de.keineDateien,
    "probe.oder_eigenes": "Eigenes Material",
    // Ticket 698: Das Lernen mit anderen ist nur in der App ein Platzhalter. Das Schaufenster zeigt es wie bisher.
    "profil.oeffnen": "Streak, Verlauf und Freunde",
    "profil.oeffnen_ohne_streak": "Verlauf und Freunde",
    "gemeinsam.oeffnen": "Gemeinsam lernen: Challenges und E-Learnings",
    "gemeinsam.beschreibung": "Hier lernst du mit anderen: in einer Challenge mit einem gemeinsamen Ziel oder mit einem E-Learning, das jemand geteilt hat.",
    "attrappe.hinweis": "Diese Funktion gibt es noch nicht. Dein Interesse ist vermerkt.",
    "einstellungen.zuruecksetzen_frage": "Alle Inhalte werden endgültig gelöscht, auch der Papierkorb und deine Freunde. Benutzername und Passwort bleiben.",
    "einstellungen.xp_hilfe": "Betrifft nur deine eigene Anzeige. Freunde und Challenge-Teilnehmende sehen deine XP immer.",
    "einstellungen.streak_hilfe": "Aus: Du siehst deinen Streak nicht mehr. Deine Freunde sehen ihn weiter. Turned zählt weiter, nach dem Einschalten stimmt er wieder.",
    "transparenz.attrappen.text": "Manche Knöpfe gehören zu Funktionen, die es noch nicht gibt, zurzeit „Externe Evidenz suchen“ beim Widerspruch im Material. Ein Klick darauf wird gezählt. Gezählt bleiben auch die Klicks auf den früheren Reiter „Bedeutung“ in der Suche des Viewers.",
    "e_learning.beschreibung": "Stelle aus einem Thema ein E-Learning zusammen und teile es per Link und Passwort. Oder öffne eines, das du bekommen hast.",
    "e_learning.loeschen_frage": "Link und Fassung löschen? Wer das E-Learning schon geöffnet hat, behält seine Kopie.",
    "e_learning.schritt_2": "SCHRITT 3 VON 3 · TEILEN",
    "e_learning.link_bleibt": "Link und Passwort bleiben gleich. Wer das E-Learning schon geöffnet hat, entscheidet selbst, ob die Änderungen dazukommen.",
    "e_learning.fassung_gespeichert": "Neue Fassung gespeichert. Der Link ist derselbe.",
    "transparenz.zusagen.sichtbarkeit_inhalt": "Nur du siehst deine Inhalte. Dein Tagebuch siehst nur du. Turny liest es nicht, und kein Anbieter von KI-Modellen bekommt es. Freunde sehen Benutzername, Streak, XP und ob das Ziel für die Lernzeit erreicht ist. Schaltest du deinen Streak in den Einstellungen aus, sehen sie ihn weiter. Challenge-Teilnehmende, die nicht befreundet sind, sehen nur Benutzername und Fortschritt in der Challenge. Nach dem Blockieren seht ihr beide nichts mehr voneinander, bis die blockierende Person es zurücknimmt. Ein E-Learning gibt nur das gewählte Material weiter, als Kopie. Der Ersteller sieht nichts von den Lernenden. Die Betreiber von turned sehen Inhalte nur anonymisiert und zusammengefasst, etwa häufige Fragen, nie wer etwas gefragt hat. Ausnahme Feedback: Eine Meldung liest die Entwicklung von Turned im Wortlaut, ohne deinen Benutzernamen",
  },
  en: {
    "begruessung.turny": "Hi, I’m Turny, your study buddy. I’ll use a recorded conversation to show you how learning with me works.",
    "begruessung.hinweis": "No AI is connected in this demo.",
    "demo.material.text": "Turny learns with you from your material. For the demo, three short chapters from a book on sourdough bread are ready, the sample PDFs. They are already selected.",
    "demo.antwort.text": "Turny first asks what you already know. If you know nothing yet, that is no problem.",
    "demo.antwort.regler": "",
    "demo.antwort.aufgabe": "Tap “Don't know”.",
    "demo.naechste.text": "For the demo your answer is already in the field, in the app you write your own. The slider shows how sure you are.",
    "demo.naechste.aufgabe": "Set the slider and tap Send.",
    "demo.termine.text": "Do you have an exam? Enter the date here or on the topic page. Then you see how many days you have left. That was the demo.",
    "upload.erklaerung": TEXTE.en.keineDateien,
    "probe.oder_eigenes": "Your own material",
    "profil.oeffnen": "Streak, history and friends",
    "profil.oeffnen_ohne_streak": "History and friends",
    "gemeinsam.oeffnen": "Learn together: challenges and e-learnings",
    "gemeinsam.beschreibung": "Here you learn with others: in a challenge with a shared goal or with an e-learning someone shared.",
    "attrappe.hinweis": "This feature does not exist yet. Your interest has been noted.",
    "einstellungen.zuruecksetzen_frage": "All content will be deleted for good, including the trash and your friends. Your username and password stay.",
    "einstellungen.xp_hilfe": "Affects only your own view. Friends and challenge participants always see your XP.",
    "einstellungen.streak_hilfe": "Off: you no longer see your streak. Your friends still see it. Turned keeps counting, so it is right again once you switch it back on.",
    "transparenz.attrappen.text": "Some buttons belong to features that do not exist yet, currently “Search external evidence” at a contradiction in the material. A click on one is counted. Clicks on the former “Meaning” tab in the viewer search also stay counted.",
    "e_learning.beschreibung": "Put together an e-learning from a topic and share it with a link and password. Or open one you received.",
    "e_learning.loeschen_frage": "Delete link and version? Anyone who already opened the e-learning keeps their copy.",
    "e_learning.schritt_2": "STEP 3 OF 3 · SHARE",
    "e_learning.link_bleibt": "Link and password stay the same. Anyone who already opened the e-learning decides whether to take over the changes.",
    "e_learning.fassung_gespeichert": "New version saved. The link is the same.",
    "transparenz.zusagen.sichtbarkeit_inhalt": "Only you see your content. Only you see your diary. Turny does not read it, and no provider of AI models receives it. Friends see username, streak, XP and whether the study time goal is reached. If you switch off your streak in the settings, they still see it. Challenge participants who are not friends see only username and progress in the challenge. After a block, neither of you sees anything of the other until the person who blocked undoes it. An e-learning passes on only the chosen material, as a copy. The creator sees nothing of the learners. The operators of turned see content only anonymised and aggregated, such as frequent questions, never who asked what. Exception feedback: the developer of Turned reads a report word for word, without your username",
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
