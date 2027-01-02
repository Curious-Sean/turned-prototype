import type { Sprache } from "../shared/schemas";
import type { AblaufId } from "./Ablaeufe";
import { filmwerkzeug, turny, type Bildname, type Film, type Rechteck } from "./filmwerkzeug";

// Ticket 580: die Szenen der Abläufe, ein Film je Wunsch der lernenden Person. Jeder beginnt mit ihrem Wunsch, zeigt jeden
// Klick und endet, wenn das Ziel erreicht ist, nach höchstens etwa einer Minute. Weil jeder einzeln startet, erklärt jeder
// seine Fachwörter selbst. `npm run film:bilder` macht die Bilder neu.

type Werkzeug = ReturnType<typeof filmwerkzeug>;

/** So breit ist ein Ausschnitt auf der schmalen Bühne höchstens, sonst ist die Schrift am Handy zu klein. */
const ENG = 400;

interface Ansicht {
  /** Was die breite Bühne zeigt, ohne Angabe das ganze Bild. */
  ort?: Rechteck;
  /** Was die schmale Bühne zeigt. Ohne Angabe die Umgebung von Klick oder Rahmen. */
  eng?: Rechteck;
  rahmen?: Rechteck;
  klick?: Rechteck;
}

function regie(f: Werkzeug) {
  /** Der Wunsch der Person, zu Beginn jedes Ablaufs. */
  const wunsch = (de: string, en: string) => {
    const { von, bis } = f.sag(de, en);
    f.el(von + 0.1, bis, [70, 130, 580, 190], "blase titel wunsch", `<span>${f.w(de, en)}</span>`);
    f.el(von + 0.6, bis, [260, 370, 200, 120], "", turny(200));
  };
  const umgebung = ([x, y, b, h]: Rechteck): Rechteck => {
    const links = b > ENG ? x - 12 : x + b / 2 - ENG / 2;
    const oben = h > ENG ? y - 12 : y + h / 2 - ENG / 2;
    return [Math.max(0, Math.min(1280 - ENG, links)), Math.max(0, Math.min(720 - ENG, oben)), ENG, ENG];
  };
  const blick = (ab: number, a: Ansicht) => {
    const mitte = a.klick ?? a.rahmen;
    const zuBreit = (a.ort ?? [0, 0, 1280, 720])[2] > ENG + 60;
    return { ab, ...a, ...(a.eng === undefined && zuBreit && mitte ? { eng: umgebung(mitte) } : {}) };
  };
  /** Ein Satz zu einem Bild. Mehrere Ansichten teilen sich die Zeit. `ganz`: Das Bild steht zuerst als Ganzes da. */
  const szene = (de: string, en: string, bild: Bildname, ansichten: Ansicht[], wo?: { ganz?: boolean; schild?: string }) => {
    const { von, bis } = f.sag(de, en);
    const start = von + (wo?.ganz ? 0.9 : 0);
    const dauer = (bis - start) / ansichten.length;
    f.zeig(bild, von, bis, ansichten.map((a, i) => blick(start + i * dauer, a)), wo?.schild);
  };
  return { wunsch, szene };
}

/** Der Anfang der Zeilen, für die schmale Bühne. */
const linkerTeil = ([x, y, , h]: Rechteck): Rechteck => [x, y, ENG, h];

/** Kopfleiste links, mit Menü und Plus. */
const OBEN_LINKS: Rechteck = [0, 0, 480, 230];

const SZENEN: Record<AblaufId, (f: Werkzeug) => void> = {
  pruefung(f) {
    const { stelle, anteil, w } = f;
    const { wunsch, szene } = regie(f);
    const hochladen = anteil(stelle("nt-material", "dialog"), 0, 0.4, 1, 1);
    wunsch("Ich habe ein Skript und in drei Wochen eine Prüfung.", "I have lecture notes and an exam in three weeks.");
    szene("Klick auf das Plus und dann auf „Neues Thema“. Ein Thema ist dein ganzes Fach oder Kapitel.", "Click the plus, then “New topic”. A topic is your whole subject or chapter.", "neu", [{ ort: OBEN_LINKS, klick: stelle("neu", "thema") }], { ganz: true });
    szene("Gib dem Thema einen Namen und trag den Tag der Prüfung ein.", "Give the topic a name and enter the day of the exam.", "nt-thema", [
      { ort: stelle("nt-thema", "dialog"), rahmen: stelle("nt-thema", "termin"), eng: [320, 240, 400, 240] },
      { ort: stelle("nt-thema", "dialog"), klick: stelle("nt-thema", "weiter") },
    ]);
    szene("Unter „Rahmen“ steht, was du schon mitbringst. Danach wählt Turny, die KI, ihre Beispiele. Alles hier ist freiwillig.", "“Frame” holds what you already bring along. Turny, the AI, picks its examples to match. Everything here is optional.", "nt-rahmen", [
      { ort: stelle("nt-rahmen", "dialog"), eng: [320, 200, 400, 300] },
      { ort: stelle("nt-rahmen", "dialog"), klick: stelle("nt-rahmen", "weiter") },
    ]);
    szene("Dann lädst du dein Skript hoch und bestätigst, dass es nicht vertraulich ist.", "Then you upload your notes and confirm that they are not confidential.", "nt-material", [
      { ort: hochladen, rahmen: stelle("nt-material", "haken"), eng: [325, 490, 400, 230] },
      { ort: hochladen, klick: stelle("nt-material", "weiter") },
    ]);
    szene("Drück auf „Turny schlägt Lernziele vor“. Turny liest das Skript und nennt, was du am Ende können sollst.", "Press “Turny suggests learning goals”. Turny reads the notes and lists what you should be able to do in the end.", "nt-lernziele", [{ ort: stelle("nt-lernziele", "dialog"), rahmen: stelle("nt-lernziele", "ziele") }]);
    szene("Wähl ab, was nicht passt, oder schreib eigene dazu. Dann legst du das Thema an.", "Untick what does not fit, or add your own. Then you create the topic.", "nt-lernziele", [
      { ort: stelle("nt-lernziele", "dialog"), rahmen: stelle("nt-lernziele", "eigenes") },
      { ort: stelle("nt-lernziele", "dialog"), klick: stelle("nt-lernziele", "anlegen") },
    ]);
    szene("Auf der Seite des Themas liegt jetzt alles. „Plan“ zeigt dir den Weg bis zur Prüfung.", "Everything is now on the topic page. “Plan” shows you the way to the exam.", "nt-fertig", [{ ort: stelle("nt-fertig", "lernziele"), klick: stelle("nt-fertig", "plan") }], { ganz: true });
    szene("Der Plan ordnet die Lernziele so, dass eines auf dem anderen aufbaut. Du kannst anfangen.", "The plan orders the learning goals so that one builds on the other. You are ready to start.", "nt-plan", [{ ort: stelle("nt-plan", "ziele") }], { ganz: true, schild: w("Themenseite, dann „Plan“", "Topic page, then “Plan”") });
  },

  plan(f) {
    const { stelle, anteil, w } = f;
    const { wunsch, szene } = regie(f);
    wunsch("Ich möchte den Plan abändern.", "I want to change the plan.");
    szene("Der Plan ordnet deine Lernziele, also alles, was du können willst. Er steht auf der Seite deines Themas.", "The plan orders your learning goals, everything you want to be able to do. It is on your topic’s page.", "thema-plan", [{ ort: anteil(stelle("thema-plan", "lernziele"), 0, 0, 1, 0.6), klick: stelle("thema-plan", "plan") }], { ganz: true });
    szene("Die Zahlen zeigen die Reihenfolge. Du willst zuerst wissen, warum Brot schimmelt? Klick auf eine Zahl.", "The numbers show the order. Want to know first why bread goes mouldy? Click a number.", "themaplan", [
      { ort: stelle("themaplan", "ziele"), eng: [0, 90, 400, 400] },
      { ort: [0, 0, 700, 340], klick: stelle("themaplan", "zahl") },
    ]);
    szene("Die Liste zeigt alle Lernziele in ihrer Reihenfolge.", "The list shows all learning goals in order.", "themaplan-liste", [{ ort: stelle("themaplan-liste", "liste"), rahmen: stelle("themaplan-liste", "lagern") }], { ganz: true });
    szene("Zieh das Lernziel nach oben. Am Handy ziehst du mit dem Finger.", "Drag the learning goal to the top. On a phone, drag it with your finger.", "themaplan-liste", [
      { ort: stelle("themaplan-liste", "liste"), klick: stelle("themaplan-liste", "lagern") },
      { ort: stelle("themaplan-liste", "liste"), klick: stelle("themaplan-liste", "oben") },
    ]);
    szene("Jetzt steht es zuoberst. Die übrigen rücken nach.", "Now it is at the top. The others move down.", "themaplan-neu", [{ ort: stelle("themaplan-neu", "liste"), rahmen: stelle("themaplan-neu", "lagern") }]);
    szene("Gespeichert ist schon. War es ein Versehen? Der Pfeil zurück nimmt die letzte Änderung zurück.", "It is already saved. Was it a slip? The back arrow undoes the last change.", "themaplan-neu", [{ ort: [0, 0, 700, 340], rahmen: stelle("themaplan-neu", "zurueck") }]);
    szene("Deine nächste Session, also deine nächste Lernrunde, beginnt mit diesem Lernziel.", "Your next session, that is your next round of studying, starts with this learning goal.", "session-plan-neu", [{ ort: stelle("session-plan-neu", "ziele"), rahmen: stelle("session-plan-neu", "lagern") }], { ganz: true, schild: w("in der Session, Reiter „Plan“", "in the session, “Plan” tab") });
    szene("Eine schon begonnene Session behält ihren Plan. Dort änderst du ihn genauso.", "A session you have already started keeps its plan. There you change it the same way.", "plan-gross", [{ ort: stelle("plan-gross", "ziele") }], { schild: w("in der Session, Reiter „Plan“", "in the session, “Plan” tab") });
  },

  kurz(f) {
    const { stelle, anteil } = f;
    const { wunsch, szene } = regie(f);
    const dialog = stelle("session", "gespraech");
    const hinweis = stelle("session", "hinweis");
    const amHinweis: Rechteck = [dialog[0], hinweis[1] - 60, 560, 200];
    const amHinweisEng: Rechteck = [dialog[0], hinweis[1] - 60, 400, hinweis[3] + 120];
    wunsch("Ich habe heute 25 Minuten.", "I have 25 minutes today.");
    szene("Plus, dann „Neue Session“: eine Lernrunde mit Turny, der KI.", "Plus, then “New session”: a round of studying with Turny, the AI.", "neu", [{ ort: OBEN_LINKS, klick: stelle("neu", "session") }], { ganz: true });
    szene("Wähl die Lernziele, also was du können willst.", "Choose the learning goals, what you want to be able to do.", "neue-session-start", [
      { ort: anteil(stelle("neue-session-start", "dialog"), 0, 0.2, 1, 1), rahmen: stelle("neue-session-start", "lernziele") },
      { ort: anteil(stelle("neue-session-start", "dialog"), 0, 0.2, 1, 1), klick: stelle("neue-session-start", "starten") },
    ]);
    szene("Stell ein, wie Turny fragen soll. Dann „Plan erstellen“.", "Set how Turny should ask. Then “Create plan”.", "neue-session-art", [{ ort: anteil(stelle("neue-session-art", "dialog"), 0, 0.2, 1, 1), klick: stelle("neue-session-art", "erstellen") }]);
    szene("Leg das Handy weg, und los geht es.", "Put your phone away, and off you go.", "ablenkungen", [{ ort: stelle("ablenkungen", "fenster"), klick: stelle("ablenkungen", "los") }]);
    szene("Oben läuft der Pomodoro: 25 Minuten lernen, dann Pause.", "The Pomodoro timer: 25 minutes of studying, then a break.", "session-zuerst", [{ ort: [840, 0, 440, 230], rahmen: stelle("session-zuerst", "pomodoro") }], { ganz: true });
    szene("Turny fragt zuerst. Klick auf das Mikrofon und denk laut.", "Turny asks first. Click the microphone and think aloud.", "session-zuerst", [{ ort: stelle("session-zuerst", "frage"), klick: stelle("session-zuerst", "mikrofon") }]);
    szene("Stimmt etwas nicht, bekommst du einen Hinweis statt der Lösung.", "If something is off, you get a hint instead of the solution.", "session", [{ ort: amHinweis, eng: amHinweisEng, rahmen: hinweis }], { ganz: true });
    szene("Klick auf die gelbe Marke: Darauf stützt sich Turny.", "Click the yellow mark: this is what Turny relies on.", "session", [{ ort: amHinweis, eng: amHinweisEng, klick: stelle("session", "beleg") }]);
    szene("Klick darauf, und rechts öffnet sich das PDF.", "Click it, and the PDF opens on the right.", "beleg", [{ ort: amHinweis, klick: stelle("beleg", "wortlaut") }]);
    szene("Hier liest du im Zusammenhang nach.", "Here you can read it in context.", "fundstelle", [{ ort: anteil(stelle("fundstelle", "viewer"), 0, 0.35, 1, 1), eng: anteil(stelle("fundstelle", "viewer"), 0, 0.35, 1, 1) }]);
    szene("Eine Frage nebenbei? Als Nebenfrage, die Session wartet.", "A question on the side? Ask it here, the session waits.", "nebenfrage-menue", [{ ort: [852, 320, 400, 310], eng: [852, 270, 400, 360], klick: stelle("nebenfrage-menue", "eintrag") }]);
    szene("Nach 25 Minuten klickst du oben auf die Uhr und auf „Abschliessen“.", "After 25 minutes, click the timer at the top and then “Finish”.", "pomodoro", [{ ort: [840, 0, 440, 500], klick: stelle("pomodoro", "abschliessen") }]);
    szene("Nach letzten Fragen erzählst du aus dem Gedächtnis nach.", "After a few last questions, you retell from memory.", "nacherzaehlen", [{ ort: stelle("nacherzaehlen", "frage") }]);
    szene("Du siehst, was noch fehlte. Das kommt bald wieder.", "You see what was missing. It comes back soon.", "rueckmeldung", [{ ort: stelle("rueckmeldung", "karte"), eng: linkerTeil(stelle("rueckmeldung", "karte")) }], { ganz: true });
  },

  morgen(f) {
    const { stelle, anteil } = f;
    const { wunsch, szene } = regie(f);
    const nach = stelle("uebersicht", "nacherzaehlen");
    const karten = stelle("uebersicht", "karten");
    const liste = stelle("uebersicht", "liste");
    const oben: Rechteck = [840, 0, 440, 230];
    wunsch("Am nächsten Tag: Was ist dran?", "The next day: What is due?");
    szene("Die Übersicht, deine Startseite, sammelt alles, was heute zum Wiederholen dran ist.", "The overview, your home page, collects everything that is due for review today.", "uebersicht", [{ ort: liste, rahmen: [nach[0], nach[1], nach[2], karten[1] + karten[3] - nach[1]] }], { ganz: true });
    szene("Karten sind einzelne Fragen zum Stoff von gestern. Klick auf „Wiederholen“.", "Cards are single questions on yesterday’s material. Click “Review”.", "uebersicht", [{ ort: liste, klick: stelle("uebersicht", "wiederholen") }]);
    szene("Antworte aus dem Gedächtnis und sag dazu, wie sicher du bist.", "Answer from memory and say how sure you are.", "karte-frage", [{ ort: stelle("karte-frage", "karte"), eng: linkerTeil(stelle("karte-frage", "karte")) }, { ort: stelle("karte-frage", "karte"), klick: stelle("karte-frage", "senden") }]);
    szene("Dann vergleichst du mit der Antwort und bewertest dich selbst.", "Then you compare with the answer and rate yourself.", "karte-antwort", [{ ort: stelle("karte-antwort", "karte"), eng: linkerTeil(stelle("karte-antwort", "karte")) }, { ort: stelle("karte-antwort", "karte"), klick: stelle("karte-antwort", "gut") }]);
    szene("Eine Session, also eine Lernrunde, erzählst du später nochmals nach.", "A session, one round of studying, is something you retell again later.", "uebersicht", [{ ort: liste, klick: stelle("uebersicht", "nacherzaehlenKnopf") }]);
    szene("Schreib oder sprich, was du noch weisst. Turny sagt dir, was fehlt.", "Write or say what you still know. Turny tells you what is missing.", "nacherzaehlen-spaeter", [{ ort: stelle("nacherzaehlen-spaeter", "karte"), rahmen: stelle("nacherzaehlen-spaeter", "feld") }], { ganz: true });
    szene("Du kannst dich nicht entscheiden? Klick auf das Glücksrad.", "Can’t decide? Click the wheel of fortune.", "uebersicht", [{ ort: oben, klick: stelle("uebersicht", "rad") }], { ganz: true });
    szene("Ein Dreh kostet eine Socke. Die strickt Turny, während du lernst.", "One spin costs a sock. Turny knits them while you study.", "rad", [{ ort: stelle("rad", "karte"), klick: stelle("rad", "drehen") }]);
    szene("Turny hat gewählt. „Öffnen“, und du lernst.", "Turny has chosen. “Open”, and you are studying.", "rad-ergebnis", [{ ort: anteil(stelle("rad-ergebnis", "karte"), 0, 0.3, 1, 1), klick: stelle("rad-ergebnis", "oeffnen") }]);
  },

  unterwegs(f) {
    const { stelle } = f;
    const { wunsch, szene } = regie(f);
    const treffer = stelle("suche-uebersicht", "treffer");
    const obere: Rechteck = [treffer[0], 0, treffer[2], treffer[1] + treffer[3]];
    wunsch("Ich habe zehn Minuten im Zug.", "I have ten minutes on the train.");
    szene("Klick auf der Übersicht, deiner Startseite, ins Suchfeld.", "On the overview, your home page, click the search field.", "uebersicht", [{ ort: [0, 48, 900, 260], klick: stelle("uebersicht", "suchfeld") }], { ganz: true });
    szene("Schreib ein Stichwort zu dem, was du lernen willst: „Dampf im Ofen“.", "Type a keyword for what you want to study: “steam in the oven”.", "suche-uebersicht", [{ ort: obere, rahmen: stelle("suche-uebersicht", "feld") }]);
    szene("Turned zeigt die Sessions und Kartendecks, die dazu passen.", "Turned shows the sessions and card decks that match.", "suche-uebersicht", [{ ort: obere, rahmen: treffer }]);
    szene("Ein Kartendeck passt in zehn Minuten. Es enthält die Fragen einer Lernrunde. Klick darauf.", "A card deck fits into ten minutes. It holds the questions from one round of studying. Click it.", "suche-uebersicht", [{ ort: obere, klick: stelle("suche-uebersicht", "deck") }]);
    szene("Die erste Karte steht da. Antworte kurz und aus dem Gedächtnis.", "The first card is there. Answer briefly and from memory.", "karte-frage", [{ ort: stelle("karte-frage", "karte"), eng: linkerTeil(stelle("karte-frage", "karte")) }, { ort: stelle("karte-frage", "karte"), klick: stelle("karte-frage", "senden") }], { ganz: true });
    szene("Vergleich mit der Antwort und bewerte dich selbst.", "Compare with the answer and rate yourself.", "karte-antwort", [{ ort: stelle("karte-antwort", "karte"), eng: linkerTeil(stelle("karte-antwort", "karte")) }, { ort: stelle("karte-antwort", "karte"), klick: stelle("karte-antwort", "gut") }]);
    szene("Fertig. Steigst du früher aus, bleibt der Rest für später.", "Done. If you get off earlier, the rest stays for later.", "wieder-fertig", [{ ort: stelle("wieder-fertig", "karte"), rahmen: stelle("wieder-fertig", "karte") }], { ganz: true });
  },

  nachschlagen(f) {
    const { stelle, anteil } = f;
    const { wunsch, szene } = regie(f);
    const suche: Rechteck = [190, 60, 900, 400];
    wunsch("Wo stand das nochmal?", "Where did I read that?");
    szene("Klick links oben auf das Menü. Es öffnet die Seitenleiste.", "Click the menu at the top left. It opens the sidebar.", "uebersicht", [{ ort: OBEN_LINKS, klick: stelle("uebersicht", "menue") }], { ganz: true });
    szene("Such nach Kruste und \"105 °C\". Anführungszeichen suchen den genauen Wortlaut.", "Search for crust and \"105 °C\". Quotation marks search for the exact wording.", "suche-leiste", [{ ort: anteil(stelle("suche-leiste", "leiste"), 0, 0, 1, 0.47), rahmen: stelle("suche-leiste", "feld") }], { ganz: true });
    szene("Die Suche findet deine Notiz, eine Karte und dein PDF. Klick auf das PDF.", "The search finds your note, a card and your PDF. Click the PDF.", "suche-leiste", [{ ort: anteil(stelle("suche-leiste", "leiste"), 0, 0, 1, 0.47), klick: stelle("suche-leiste", "pdf") }]);
    szene("Es öffnet sich an der richtigen Seite. Die Stelle ist gelb.", "It opens on the right page. The passage is yellow.", "suche-pdf", [{ ort: [28, 350, 1000, 370], eng: [140, 350, 400, 370] }], { ganz: true });
    szene("Du willst beim Lernen damit arbeiten? Klick in deiner Session, also deiner Lernrunde, auf „Im Kontext“.", "Want to work with it while studying? In your session, your round of studying, click “In context”.", "session", [{ ort: stelle("session", "frage"), klick: stelle("session", "kontext") }], { ganz: true });
    szene("Hier steht, was Turny, die KI, gerade mitliest. Klick auf „Dokument hinzufügen“.", "This is what Turny, the AI, is reading along. Click “Add document”.", "kontext", [{ ort: anteil(stelle("kontext", "liste"), 0, 0, 1, 0.6), klick: stelle("kontext", "hinzu") }]);
    szene("Dieselbe Suche findet auch deine Notiz. Klick auf „Zur Session hinzufügen“.", "The same search finds your note too. Click “Add to session”.", "suche-session", [{ ort: suche, klick: stelle("suche-session", "hinzu") }], { ganz: true });
    szene("Die Notiz ist in der Session. Turny kann sich darauf stützen, und du lernst weiter.", "The note is in the session. Turny can rely on it, and you keep studying.", "suche-dazu", [{ ort: suche, rahmen: stelle("suche-dazu", "hinzu") }]);
  },

  falsch(f) {
    const { stelle, anteil } = f;
    const { wunsch, szene } = regie(f);
    const karte = stelle("bewertung", "karte");
    wunsch("Turny liegt falsch.", "Turny is wrong.");
    szene("Turny ist eine KI und irrt sich manchmal. Hier zählt sie 105 °C als Fehler und verlangt 170 °C.", "Turny is an AI and sometimes gets things wrong. Here it marks 105 °C as a mistake and asks for 170 °C.", "bewertung", [{ ort: stelle("bewertung", "gespraech"), rahmen: karte }], { ganz: true });
    szene("Prüf zuerst selbst nach. Klick auf die gelbe Marke, sie nennt die Stelle in deinem PDF.", "Check for yourself first. Click the yellow mark, it names the passage in your PDF.", "bewertung", [{ ort: karte, klick: stelle("bewertung", "beleg") }]);
    szene("Klick auf den Ausschnitt. Die Seite öffnet sich rechts.", "Click the excerpt. The page opens on the right.", "bewertung-beleg", [{ ort: stelle("bewertung-beleg", "karte"), klick: stelle("bewertung-beleg", "wortlaut") }]);
    szene("Dort steht: Bräunen beginnt bei 105 °C. Bei 170 °C karamellisiert der Zucker. Du hattest recht.", "It says: Browning starts at 105 °C. At 170 °C the sugar caramelises. You were right.", "bewertung-pdf", [{ ort: anteil(stelle("bewertung-pdf", "viewer"), 0, 0.5, 1, 1) }], { ganz: true });
    szene("Klick auf „Lösung scheint falsch“.", "Click “Solution seems wrong”.", "bewertung", [{ ort: karte, klick: stelle("bewertung", "melden") }]);
    szene("Wähl, was nicht stimmt, und sende es ab. Es geht ohne deinen Namen an die Entwicklung von Turned.", "Choose what is wrong and send it. It goes to the developer of Turned without your name.", "melden", [
      { ort: stelle("melden", "dialog"), rahmen: stelle("melden", "grund") },
      { ort: stelle("melden", "dialog"), klick: stelle("melden", "absenden") },
    ]);
    szene("Manchmal widerspricht sich auch dein Material. Dann zeigt dir Turny beide Stellen.", "Sometimes your material contradicts itself. Then Turny shows you both passages.", "widerspruch", [
      { ort: stelle("widerspruch", "karte"), eng: anteil(stelle("widerspruch", "karte"), 0, 0, 0.55, 1), rahmen: stelle("widerspruch", "stellen") },
      { ort: stelle("widerspruch", "karte"), eng: anteil(stelle("widerspruch", "karte"), 0.45, 0, 1, 1), rahmen: stelle("widerspruch", "stellen") },
    ], { ganz: true });
    szene("Du liest beide nach und entscheidest, was gilt. „Externe Evidenz suchen“ sucht im Web weiter.", "You read both and decide which one holds. “Search external evidence” continues on the web.", "widerspruch", [{ ort: stelle("widerspruch", "karte"), klick: stelle("widerspruch", "evidenz") }]);
  },

  stand(f) {
    const { stelle } = f;
    const { wunsch, szene } = regie(f);
    const ziele = stelle("stand-ziele", "lernziele");
    wunsch("Kurz vor der Prüfung: Wo stehe ich?", "Just before the exam: Where do I stand?");
    szene("Öffne auf der Übersicht, deiner Startseite, dein Thema.", "On the overview, your home page, open your topic.", "stand-uebersicht", [{ klick: stelle("stand-uebersicht", "thema") }]);
    szene("Unter „Termine“ siehst du: noch drei Tage bis zur Prüfung.", "Under “Dates” you see: three days left until the exam.", "stand", [{ ort: stelle("stand", "termine"), rahmen: stelle("stand", "termine") }], { ganz: true });
    szene("Die Lernziele sind alles, was du können willst. Die Farbe zeigt, wie sicher jedes sitzt.", "The learning goals are everything you want to be able to do. The colour shows how well each one sticks.", "stand-ziele", [{ ort: ziele, eng: [ziele[0] + 330, ziele[1], 400, 400] }], { ganz: true });
    szene("Öffne links oben das Menü. Unter „Meine Fehler“ stehen deine Lücken. Klick auf die oberste.", "Open the menu at the top left. “My mistakes” lists your gaps. Click the first one.", "leiste-fehler", [{ ort: stelle("leiste-fehler", "abschnitt"), eng: stelle("leiste-fehler", "abschnitt"), klick: stelle("leiste-fehler", "fehler") }], { ganz: true });
    szene("Eine Fehlvorstellung ist ein Fehler, bei dem du sicher warst. Fang mit ihr an.", "A misconception is a mistake you were sure about. Start with that one.", "fehler", [{ ort: stelle("fehler", "erster"), rahmen: stelle("fehler", "erster") }], { ganz: true });
    szene("Klick auf „Nochmal üben“.", "Click “Practise again”.", "fehler", [{ ort: stelle("fehler", "erster"), klick: stelle("fehler", "ueben") }]);
    szene("Die Frage kommt sofort nochmals. Beantwortest du sie später ohne Hilfe richtig, ist der Fehler behoben.", "The question comes back at once. Answer it correctly later without help, and the mistake is fixed.", "fehler-ueben", [{ ort: stelle("fehler-ueben", "karte"), eng: linkerTeil(stelle("fehler-ueben", "karte")) }]);
  },
};

/** Ein Ablauf in einer Sprache. `schmal`: für das Handy, siehe buehnenmasse. */
export function ablaufBauen(id: AblaufId, sprache: Sprache, schmal: boolean): Film {
  const werkzeug = filmwerkzeug(sprache, schmal);
  SZENEN[id](werkzeug);
  return werkzeug.fertig();
}
