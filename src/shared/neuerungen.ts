/**
 * Ticket 585: was jede Version bringt, die neueste zuerst. Die Versionsnummer pflegt nur `package.json`; ein Test prüft,
 * dass der oberste Eintrag dazu passt. Was die drei Zahlen heissen, steht in docs/development.md unter "Versions".
 */
export interface Neuerung {
  version: string;
  /** Tag der Version, JJJJ-MM-TT. */
  datum: string;
  punkte: { de: string; en: string }[];
}

export const NEUERUNGEN: Neuerung[] = [
  {
    version: "0.11.0",
    datum: "2027-01-02",
    punkte: [
      { de: "Turny sucht dir auf Bitte ein echtes Bild zur offenen Frage und fragt dich dazu ab. Woher das Bild stammt, siehst du nach deiner Antwort.", en: "Ask Turny for a real image about the open question, and it finds one and asks you about it. You see where the image comes from after your answer." },
      { de: "Die Recherche im Web stellt bei einem mehrdeutigen Auftrag zuerst Rückfragen, liest lange Seiten gezielter und prüft die Aussagen im Bericht an der Quelle. Ein Bericht dauert dafür länger und kostet mehr.", en: "When a request is ambiguous, web research first asks you questions. It reads the relevant parts of long pages and checks the statements in the report against the source. In return, a report takes longer and costs more." },
      { de: "Deine häufigen Quellen für die Websuche legst du in den Einstellungen selbst fest, etwa eine Website oder \"Lehrbücher\".", en: "You set your own frequent sources for the web search in the settings, for example a website or \"textbooks\"." },
      { de: "Die Suche auf der Übersicht und der Themenseite versteht mit deinem Sprachmodell, was du lernen willst, und fragt nach, wenn es unklar ist.", en: "With your language model, the search on the overview and the topic page understands what you want to study and asks when it is unclear." },
      { de: "Grosse Ordner sind viel schneller bereit. Turned liest die Bilder darin im Hintergrund weiter und zeigt, wie viele Seiten schon gelesen sind.", en: "Large folders are ready much sooner. Turned keeps reading the images in the background and shows how many pages are done." },
      { de: "Ein Dokument kann zu mehreren Themen gehören. Unter \"Bereits in Turned\" wählst du eines, das du schon hochgeladen hast.", en: "A document can belong to several topics. Under \"Already in Turned\", you choose one you have already uploaded." },
      { de: "In der Session erklärt Turny auf Klick einfacher, und du zitierst eine Stelle direkt im Textfeld. Skizzen öffnen sich im Hauptchat im Vollbild.", en: "In a session, one click gets you a simpler explanation from Turny, and you can quote a passage right in the text field. Sketches in the main chat open in full screen." },
      { de: "In \"Neue Session\" wählst du ganze Lernzielgruppen an oder ab.", en: "In \"New session\", you can select or deselect whole groups of learning goals." },
      { de: "Unter \"Inhalte\" löschst du mehrere Einträge zusammen, und auch Mitschriften lassen sich löschen.", en: "Under \"Content\", you can delete several entries at once, and handouts can be deleted too." },
      { de: "Turnys Laden hat acht neue Themes, etwa Impressionismus, Buntglas und Knete.", en: "Turny's shop has eight new themes, for example Impressionism, stained glass and modelling clay." },
      { de: "Eine Anleitung führt dich Schritt für Schritt zu einem kostenlosen Zugang über OpenRouter.", en: "A guide leads you step by step to free access through OpenRouter." },
      { de: "Foto vom Handy: Bis der QR-Code über das Internet bereit ist, verbindest du das Handy auf Wunsch über dein WLAN.", en: "Photo from your phone: until the QR code over the internet is ready, you can connect your phone through your Wi-Fi." },
      { de: "Auf dem Mac verschiebt sich Turned auf Wunsch selbst nach \"Programme\" und ersetzt dort die alte Version.", en: "On a Mac, Turned can move itself to \"Applications\" and replace the old version there." },
    ],
  },
  {
    version: "0.10.0",
    datum: "2026-12-31",
    punkte: [
      { de: "In Turnys Laden kaufst du mit deinen Socken Themes, die Turned anders aussehen lassen, auch dunkle. Anprobieren ist gratis.", en: "In Turny's shop, you spend your socks on themes that give Turned a different look, also dark ones. Trying them on is free." },
      { de: "Du lädst auch Word, PowerPoint und HTML hoch. Turned übernimmt daraus nur den Text. Bei PowerPoint nennt eine Fundstelle die Nummer der Folie.", en: "You can also upload Word, PowerPoint and HTML files. Turned takes only the text from them. For PowerPoint, a reference gives the number of the slide." },
      { de: "Findet Turny Quellen im Web, schreibt es dir auf Klick eine Zusammenfassung daraus. Quellen, die du nicht willst, nimmst du vorher aus der Liste.", en: "When Turny finds sources on the web, one click gets you a summary of them. You can remove sources you do not want from the list first." },
      { de: "Sperrt eine Website Turned aus, versucht Turned sie in einem eigenen Fenster zu lesen, danach mit deinem Schlüssel über Jina Reader. Gelingt beides nicht, kann Turny den Inhalt wiedergeben, gekennzeichnet als \"KI-erzeugtes Dokument\".", en: "If a website blocks Turned, Turned tries to read it in a window of its own, then through Jina Reader with your key. If neither works, Turny can describe the content, marked as \"AI-generated document\"." },
      { de: "Das Planen einer Session scheitert mit Modellen von OpenAI nicht mehr an der Fehlermeldung \"Missing 'sessionName'\".", en: "Planning a session with OpenAI models no longer fails with the error \"Missing 'sessionName'\"." },
      { de: "Turned startet schneller, weil es nicht mehr auf die Liste der Sprachmodelle wartet.", en: "Turned starts faster because it no longer waits for the list of language models." },
      { de: "Der Pomodoro endet nie mit einer Pause, und ein Lernblock dauert mindestens 5 Minuten.", en: "The Pomodoro never ends with a break, and a study block lasts at least 5 minutes." },
      { de: "Eine lange Quellenliste öffnet sich in der Session als Leiste rechts und verdeckt den Knopf nicht mehr.", en: "In a session, a long list of sources opens as a bar on the right and no longer covers the button." },
    ],
  },
  {
    version: "0.9.0",
    datum: "2026-12-30",
    punkte: [
      { de: "Turned gibt es jetzt auch für Linux, als Paket für Ubuntu, Debian und verwandte Systeme.", en: "Turned is now also available for Linux, as a package for Ubuntu, Debian and related systems." },
      { de: "\"Transparenz und Datenschutz\" ist neu gegliedert. Bei jedem Anbieter stehen Links zum Nachlesen und wann sie abgerufen wurden.", en: "\"Transparency and privacy\" has a new structure. Each provider has links for further reading and the date they were checked." },
      { de: "Der Erklärfilm zeigt, warum Turny auch nach Dingen fragt, die du noch nicht weisst.", en: "The explainer film shows why Turny also asks about things you do not know yet." },
    ],
  },
  {
    version: "0.8.0",
    datum: "2026-12-30",
    punkte: [
      { de: "Turned öffnet ohne Benutzername und Passwort. Deine Lerndaten und Schlüssel bleiben.", en: "Turned opens without a username and password. Your study data and keys stay." },
      { de: "Verwaltung und Entscheidungsmodelle wie Jev entfallen. Die Prüfungen übernimmt dein Sprachmodell.", en: "The administration and decision models such as Jev are gone. Your language model does the checks." },
      { de: "Du fotografierst mit dem Handy eine Notiz, und das Foto erscheint in der Session. Der erste QR-Code braucht manchmal einige Minuten.", en: "You photograph a note with your phone, and the photo appears in the session. The first QR code sometimes takes a few minutes." },
      { de: "Turny sucht für dich im Web nach Quellen oder liest eine Website. Das geht über Claude Code, ein ChatGPT-Abo oder Tavily.", en: "Turny searches the web for sources for you or reads a website. This works through Claude Code, a ChatGPT plan or Tavily." },
      { de: "Turny schlägt auch in \"Neue Session\" Lernziele vor, aus den Dokumenten, die du wählst.", en: "Turny also suggests learning goals in \"New session\", from the documents you choose." },
      { de: "Du siehst, wie weit das Hochladen ist, und brichst es jederzeit ab. Schliesst du Turned vorher, fragt es nach.", en: "You see how far an upload is and can cancel it at any time. If you close Turned before it is done, Turned asks first." },
      { de: "Fragt Turny nach, ob du noch da bist, genügt ein Klick auf \"Ja, ich bin noch dran\". Klappst du den Computer zu, pausiert die Session.", en: "When Turny asks whether you are still there, one click on \"Yes, I'm still here\" is enough. When you close your laptop, the session pauses." },
      { de: "Die Suche auf der Übersicht und der Themenseite findet mit einem Cohere-Schlüssel auch andere Wortlaute, sonst Stichwörter.", en: "With a Cohere key, the search on the overview and the topic page also finds different wordings, otherwise keywords." },
      { de: "Beim Aktualisieren unter Windows zeigt ein Fenster den Fortschritt. Danach öffnet sich Turned von selbst.", en: "When updating on Windows, a window shows the progress. Turned then opens by itself." },
      { de: "Freunde, Challenges und das Teilen von E-Learnings gibt es vorerst nicht. Sie stehen als \"Später\" da.", en: "Friends, challenges and sharing e-learnings are not available for now. They are marked \"Later\"." },
    ],
  },
  {
    version: "0.7.0",
    datum: "2026-12-29",
    punkte: [
      { de: "Du wählst die Seiten eines PDFs auch durch Ziehen mit der Maus und wählst sie so wieder ab, jetzt auch beim Erstellen eines neuen Themas.", en: "You can select the pages of a PDF by dragging with the mouse and deselect them the same way, now also when you create a new topic." },
      { de: "Du brichst einen Vorschlag für Lernziele ab und siehst, woran Turny im Hintergrund noch arbeitet.", en: "You can cancel a suggestion for learning goals and see what Turny is still working on in the background." },
      { de: "Zum Ausprobieren stehen Beispiel-PDFs zum Brotbacken in \"Neues Thema\" und \"Neue Session\".", en: "Sample PDFs about baking bread are available in \"New topic\" and \"New session\" for trying Turned out." },
      { de: "Statt Jev entscheidet auf Wunsch ein Modell von OpenRouter mit deinem eigenen Schlüssel, auch ein kostenloses.", en: "If you like, a model from OpenRouter with your own key makes the decisions instead of Jev, also a free one." },
      { de: "In der Windows- und Mac-App kann jedes Konto Turny über Claude Code laufen lassen.", en: "In the Windows and Mac app, every account can run Turny through Claude Code." },
    ],
  },
  {
    version: "0.6.0",
    datum: "2026-12-29",
    punkte: [
      { de: "Du sicherst alles verschlüsselt in einen Ordner deiner Wahl und stellst es wieder her.", en: "You can back up everything, encrypted, to a folder of your choice and restore it." },
      { de: "Turned bietet nur noch Updates an, die unterschrieben sind.", en: "Turned only offers updates that are signed." },
      { de: "Karten, Lernziele und Pläne entstehen im Hintergrund weiter, wenn du das Fenster schliesst.", en: "Cards, learning goals and plans keep being created in the background when you close the window." },
      { de: "Du importierst Karten aus Anki als Textdatei.", en: "You can import cards from Anki as a text file." },
      { de: "Für neue Karten wählst du Fragearten, Tiefe und Schwerpunkt.", en: "For new cards, you choose question types, depth and focus." },
      { de: "Die Planung kennt ein Routineziel und ein Planungsziel und verteilt die Zeit auf Wunsch am Anfang stärker.", en: "Planning has a routine goal and a planning goal and can put more study time at the start." },
      { de: "Das Mikrofon läuft über Deepgram, dein Sprachmodell oder deinen Computer.", en: "The microphone runs through Deepgram, your language model or your own computer." },
      { de: "Schach hat neue Figuren, einen Rückblick auf frühere Züge und eine Revanche.", en: "Chess has new pieces, a look back at earlier moves and a rematch." },
    ],
  },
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
