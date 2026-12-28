/**
 * Ticket 585: was jede Version bringt, die neueste zuerst. Die Versionsnummer pflegt nur `package.json`; ein Test prüft,
 * dass der oberste Eintrag dazu passt. Was die drei Zahlen heissen, steht in der README unter "Versions".
 */
export interface Neuerung {
  version: string;
  /** Tag der Version, JJJJ-MM-TT. */
  datum: string;
  punkte: { de: string; en: string }[];
}

export const NEUERUNGEN: Neuerung[] = [
  {
    version: "0.5.0",
    datum: "2026-12-28",
    punkte: [
      { de: "Turned fragt, ob es auf eine neue Version aktualisieren soll. Unter Windows genügt ein Klick, auf dem Mac lädst du die Datei.", en: "Turned asks whether to update to a new version. On Windows one click is enough, on a Mac you download the file." },
      { de: "Du spielst Schach gegen den Bot, mit deinen Karteikarten vor jedem Zug.", en: "You can play chess against the bot, with your flashcards before each move." },
      { de: "Turny läuft auf Wunsch mit lokaler KI auf deinem Computer.", en: "If you like, Turny runs on local AI on your own computer." },
      { de: "Du stellst ein, ab welcher Länge Turny ein Gespräch zusammenfasst.", en: "You choose the length from which Turny summarises a conversation." },
      { de: "Beim Hochladen eines PDFs wählst du einzelne Seiten.", en: "When uploading a PDF, you can choose single pages." },
      { de: "Karten lernen zählt im Pomodoro, und \"Weiter\" führt an den letzten Ort.", en: "Studying cards counts in the Pomodoro, and \"Continue\" returns you to where you were." },
    ],
  },
  {
    version: "0.4.0",
    datum: "2026-12-28",
    punkte: [
      { de: "Unter Windows wählst du beim Installieren den Ordner und kannst abbrechen.", en: "On Windows, you choose the folder when installing and can cancel." },
      { de: "Beim Deinstallieren fragt Turned, ob deine Lerndaten bleiben.", en: "When uninstalling, Turned asks whether to keep your study data." },
      { de: "Der Erklärfilm zeigt den neuen Stand der App.", en: "The film shows the current state of the app." },
    ],
  },
  {
    version: "0.3.0",
    datum: "2026-12-28",
    punkte: [
      { de: "Turned findet Claude Code auf dem Computer oder holt es auf Klick.", en: "Turned finds Claude Code on your computer or gets it with one click." },
      { de: "Turned erinnert dich auf Wunsch einmal am Tag ans Lernen.", en: "If you like, Turned reminds you to study once a day." },
      { de: "In den Einstellungen unter \"Daten\" lässt sich Turned zurücksetzen.", en: "You can reset Turned in the settings under \"Data\"." },
    ],
  },
  {
    version: "0.2.0",
    datum: "2026-12-28",
    punkte: [
      { de: "Beim ersten Öffnen verbindest du zuerst Turny, danach kommen Film und Demo.", en: "When you first open Turned, you connect Turny, then come the film and the demo." },
      { de: "Diagramme gibt es in drei Macharten: Schnell, Hochwertig und Nachbearbeitbar.", en: "Diagrams come in three styles: Fast, High quality and Editable." },
      { de: "Ein zweiter Film zeigt einzelne Abläufe.", en: "A second film shows individual workflows." },
      { de: "Turny stellt eine leichtere Frage, wenn du müde bist oder darum bittest.", en: "Turny asks an easier question when you are tired or ask for one." },
      { de: "Die Planung hält eine Reserve frei.", en: "Planning keeps some time in reserve." },
      { de: "Das Startpasswort lässt sich mehrmals kopieren.", en: "The start password can be copied more than once." },
      { de: "Turned gibt es auch für den Mac.", en: "Turned is also available for the Mac." },
    ],
  },
  {
    version: "0.1.0",
    datum: "2026-12-27",
    punkte: [
      { de: "Turned gibt es als Programm für Windows, ohne Docker und ohne Node.js.", en: "Turned is available as a program for Windows, without Docker and without Node.js." },
      { de: "Die Einstellungen zeigen unter \"Hilfe\" die Version.", en: "The settings show the version under \"Help\"." },
    ],
  },
];
