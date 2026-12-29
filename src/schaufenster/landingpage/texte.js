// Alle Texte der Landingpage, deutsch und englisch. Was hier steht, gilt am Computer und am Handy.
// buecher: t steht auf dem Rücken, k sind die Kapitel: z ist das Lesezeichen, t der Titel, a die linke und b die rechte Seite.
// blasen: Titel und Rest der Sprechblase je Stockwerk. Der Rest klappt hinter "Mehr" auf, nur vor der Tür steht er offen da. werk: Pflichtnennung nach CC BY 4.0.

// Ticket 625, 680: die Programmdateien auf GitHub. neuste-version.php nennt die neuste Version. Antwortet es nicht, etwa per
// Doppelklick oder ohne PHP, gilt die hier eingetragene. Ist eine Adresse leer, steht auf ihrem Knopf "Folgt bald".
const DOWNLOAD = { version: '0.6.0' };
if (/^\d+\.\d+\.\d+$/.test(window.NEUSTE_VERSION)) DOWNLOAD.version = window.NEUSTE_VERSION;
const RELEASE = `https://github.com/Curious-Sean/turned-prototype/releases/download/v${DOWNLOAD.version}/`;
DOWNLOAD.win = `${RELEASE}Turned-Setup-${DOWNLOAD.version}.exe`;
DOWNLOAD.mac = `${RELEASE}Turned-${DOWNLOAD.version}-Mac-Apple-Chip.zip`;
DOWNLOAD.intel = `${RELEASE}Turned-${DOWNLOAD.version}-Mac-Intel.zip`;

window.TEXTE = {
de: {
  titel: 'Turned: Der KI-Tutor, der fragt statt antwortet',
  beschreibung: 'Turned ist eine Lernplattform mit KI-Tutor. Turny stellt dir Fragen zu deinen eigenen Unterlagen, gibt Hinweise und nennt die Seite im PDF. Demo ohne Konto.',
  musik: 'Musik',
  musikAn: 'Musik an',
  musikAus: 'Musik aus',
  tuerMusik: 'Tür öffnen, mit Musik',
  tuerStill: 'ohne Musik',
  buchAuf: 'Buch öffnen',
  buchZu: 'Buch schliessen',
  bildGross: 'Ein Druck auf das Bild vergrössert es.',
  zumSchaufenster: 'Turned ausprobieren',
  code: 'Quellcode auf GitHub',
  quellcode: 'Quellcode',
  hinauf: 'Hinauf',
  hinunter: 'Hinunter',
  mehr: 'Mehr',
  codeZettel: ['Code auf', 'GitHub'], stock: ['Lernraum', 'Hauptstock', 'Archiv', 'Keller'],
  werk: '<a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100162" target="_blank" rel="noopener">"Meditation Impromptu 02", Kevin MacLeod</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>',
  blasen: {
  tuer: ['Willkommen bei Turned!', '<p>Ich bin Turny, dein KI-Tutor, der dich selbst denken lässt, nach dem Motto: Friction is the feature.</p><p>Lade die App herunter, damit ich dich beim Lernen deiner Unterlagen optimal unterstützen kann.</p>'],
  lernraum: ['Du denkst, du verstehst das Gelernte?', '<p>Dann erklär es mir. Beim Erklären merkst du, wo noch Wissenslücken sind. Viele fragen sich erst kurz vor der Prüfung ab, und dann fehlt die Zeit, sie zu schliessen.</p><p>Komm einen Stock tiefer, dort zeige ich dir, wie ich dich beim Lernen unterstütze.</p>'],
  hauptstock: ['Wir gehen deine Unterlagen zusammen durch:', '<p>Ich stelle dir Fragen und gebe dir einen Hinweis, wenn du nicht weiterkommst.</p><p>Mehr Informationen stehen in den zwei Büchern.</p><p>Das kostenlose Programm zum Herunterladen findest du einen Stock tiefer im Archiv.</p>'],
  archiv: ['Hier bekommst du Turned.', '<p>Öffne die Box, welche zu deinem Gerät passt.</p><p>Mehr Informationen zu dieser Betaversion findest du in den Schubladen.</p>'],
  keller: ['Turned ist Open Source', '<p>Jede Person kann den Code kostenlos nachlesen und herunterladen.</p><p>Klicke auf den Server, um zum Quellcode zu gelangen.</p>'],
},
  archiv: {
    herunterladen: 'Herunterladen', boxAuf: 'Box öffnen', schliessen: 'Schliessen', beta: 'Beta', baldDa: 'Folgt bald',
    laeuft: 'Der Download startet. Weiter unten steht, wie du Turned öffnest.',
    handy: 'Turned läuft am Computer, für das Handy gibt es kein Programm.', teilen: 'Link an mich schicken', teilenOhne: 'turned.ch am Computer öffnen',
    erstesMal: 'So öffnest du Turned zum ersten Mal',
    verweis: 'Was du zu Betaversion, KI-Zugang und deinen Daten wissen solltest, steht in den Schubladen im Archiv.',
    demoTitel: 'Zuerst ausprobieren', demoText: 'Die Demo zeigt eine Session im Browser. Du brauchst kein Konto und installierst nichts.', demo: 'Demo öffnen',
    boxen: {
      win: { name: 'Windows', titel: 'Turned für Windows', braucht: 'Windows 10 oder 11, 64-Bit-Prozessor von Intel oder AMD, rund 2 GB freier Platz.', dateien: [['win', 'Herunterladen']],
        warnung: 'Windows warnt vor dem Programm, weil es keine Signatur hat. Eine Signatur ist ein bezahlter Nachweis, von wem ein Programm stammt.',
        schritte: [`Öffne die Datei <b>Turned-Setup-${DOWNLOAD.version}.exe</b>.`, 'Windows zeigt "Der Computer wurde durch Windows geschützt". Klick auf "Weitere Informationen", dann auf "Trotzdem ausführen".', 'Klick auf "Installieren" und am Ende auf "Fertig". Turned öffnet sich, wenn du das Häkchen stehen lässt.', 'Erstelle dein Konto. Turned zeigt dir einmal ein Startpasswort, kopiere es.', 'Verbinde ein Sprachmodell: dein Claude-Abo, dein ChatGPT-Abo oder einen API-Schlüssel.'] },
      mac: { name: 'Mac', titel: 'Turned für Mac', braucht: 'macOS 13 oder neuer, rund 2 GB freier Platz. Dieses Programm hat noch niemand auf einem Mac geprüft.', dateien: [['mac', 'Herunterladen für Apple-Chip'], ['intel', 'Herunterladen für Intel']],
        // Ticket 640: Woran man erkennt, welche Datei passt. Je Datei die Zeile, wie macOS sie zeigt.
        chip: { frage: 'Welchen Mac hast du?', weg: 'Klick auf deinem Mac oben links auf den Apfel, dann auf "Über diesen Mac". Steht dort Apple oder Intel?', fenster: 'Über diesen Mac', zeilen: [['Chip', 'Apple', 'M2'], ['Prozessor', 'Intel', 'Core i5']] },
        warnung: 'macOS blockiert das Programm beim ersten Öffnen, weil Apple es nicht geprüft hat. Für diese Prüfung braucht es ein bezahltes Konto bei Apple.',
        schritte: ['Entpacke die Datei und zieh "Turned" in den Ordner "Programme".', 'Öffne Turned einmal. macOS blockiert es. Schliess die Meldung, ohne das Programm in den Papierkorb zu legen.', 'Öffne "Systemeinstellungen", "Datenschutz & Sicherheit" und klick bei Turned auf "Dennoch öffnen".', 'Erstelle dein Konto. Turned zeigt dir einmal ein Startpasswort, kopiere es.', 'Verbinde ein Sprachmodell: dein Claude-Abo, dein ChatGPT-Abo oder einen API-Schlüssel.'] },
    },
    // Was für alle Geräte gilt. Was nur ein Gerät betrifft, steht oben in seiner Box, nichts steht doppelt.
    faecher: [
      ['Betaversion', `<p>Turned ${DOWNLOAD.version} ist noch in Entwicklung. Es kann Fehler haben, und Abläufe können sich ändern.</p>`],
      ['KI-Zugang', '<p>Turny braucht ein Sprachmodell, also die KI, die antwortet. Du wählst einen von drei Zugängen:</p><ul><li><b>Claude-Abo.</b> Turned nutzt dein Abo über Claude Code, ein Programm von Anthropic. Fehlt es auf deinem Computer, lädt Turned es auf Wunsch. Du meldest dich bei Anthropic an, Turned sieht deine Anmeldung nicht. Ob Anthropic diese Nutzung in fremden Programmen erlaubt, ist nicht klar geregelt.</li><li><b>ChatGPT-Abo.</b> Du meldest dich mit deinem ChatGPT-Konto bei OpenAI an, und der Verbrauch zählt zu deinem Abo. Dieser Zugang ist mit einem echten Abo noch nicht getestet.</li><li><b>API-Schlüssel.</b> Das ist ein Passwort, das du bei einem Anbieter wie Anthropic, OpenAI, Google oder Mistral erstellst. Der Anbieter verrechnet dir den Verbrauch.</li></ul><p>Mikrofon, Websuche und die Suche nach Bedeutung brauchen auch mit einem Abo einen eigenen API-Schlüssel.</p>'],
      ['Deine Daten', '<p>Konto, Unterlagen und Lernstand liegen unverschlüsselt auf deinem Computer. Zum Antworten gehen Texte und Teile deiner Unterlagen an den KI-Anbieter, auch in die USA. Vertrauliches und Patientendaten gehören nicht hinein.</p>'],
      ['Neue Versionen', '<p><b>Windows:</b> Turned meldet eine neue Version. Nach deinem Klick installiert es sie und öffnet sich wieder.</p><p><b>Mac:</b> Turned meldet eine neue Version. Du lädst die Datei und ersetzt Turned im Ordner "Programme".</p><p>Deine Daten bleiben.</p>'],
    ],
  },
  buecher: [
  { t: 'Für Lernende', f: '#1f6a5a', e: '#5f3e26', k: [
    { z: 'Zielgruppe', t: 'Wer mit Turny lernt', a: ['Turned ist eine Lernplattform im Browser mit einem KI-Tutor namens Turny. Sie ist für Erwachsene gedacht, die auf eine Prüfung lernen und dafür eigene Unterlagen haben, etwa Skripte oder Folien als PDF.', 'Viele lesen diese Unterlagen mehrmals durch und merken erst in der Prüfung, was fehlt. Wenn du das von dir kennst, ist Turned für dich gebaut.'], b: ['Du brauchst kein Vorwissen über Lerntechniken und musst keine Prompts schreiben, also keine Anweisungen an die KI. Du lädst dein Material hoch, und Turny führt dich Schritt für Schritt hindurch.', 'Wer lieber nicht allein lernt, kann sich in Turned mit anderen Lernenden verbinden.'] },
    { z: 'Ablauf', t: 'Eine Session mit Turny', bild: ['session.png', 'Eine Session in der App: Turny prüft deine Antwort Punkt für Punkt und zeigt gelb die Stelle im Material. Rechts steht die nächste Frage.'], a: ['Du legst ein Thema an und lädst deine PDFs hoch. Turny schlägt dazu Lernziele vor, und du wählst aus, welche für dich gelten.', 'In einer Session stellt dir Turny zu jedem Schritt Fragen. Liegst du falsch, bekommst du einen Hinweis und versuchst es noch einmal. Die Lösung verrät Turny nicht sofort.'], b: ['Turny nennt die Seite in deinem Material, auf die sich eine Aussage stützt. Ein Klick öffnet sie daneben.', 'Am Ende erzählst du in eigenen Worten nach, was du verstanden hast. Daraus entstehen eine Mitschrift und Karteikarten, die dir Turned später wieder vorlegt.'] },
    { z: 'Forschung', t: 'Warum Turny fragt', a: ['Wer einen Text wieder liest, erkennt ihn wieder. Das fühlt sich an wie Wissen. Roediger und Karpicke haben 2006 verglichen: Studierende, die einen Text aus dem Gedächtnis wiedergaben, wussten eine Woche später mehr davon als jene, die ihn mehrmals lasen. Nach fünf Minuten war es noch umgekehrt.', '<small class="q">Psychological Science, 2006. <a href="https://pubmed.ncbi.nlm.nih.gov/16507066/" target="_blank" rel="noopener">Zur Studie</a></small>'], b: ['Eine KI, die alles beantwortet, nimmt dir diese Übung ab. In einem Versuch mit knapp 1000 Jugendlichen in der Türkei übte eine Gruppe Mathematik mit einem gewöhnlichen KI-Chat. In der Prüfung ohne KI schnitt sie 17 Prozent schlechter ab als die Gruppe, die nie eine KI hatte. Bei einem KI-Tutor mit Leitplanken blieb dieser Nachteil weitgehend aus.', '<small class="q">Bastani und andere, PNAS, 2025. <a href="https://doi.org/10.1073/pnas.2422633122" target="_blank" rel="noopener">Zur Studie</a></small>', 'Darum fragt Turny zuerst. Das ist anstrengender und so gewollt: Friction is the feature. Ob Turned selbst das Lernen verbessert, ist noch nicht untersucht.'] },
    { z: 'Betaversion', t: 'Was heute schon geht', bild: ['startseite.png', 'Die Startseite der App mit erfundenen Beispieldaten.'], a: ['Turned ist eine Betaversion und noch in Entwicklung. Oberfläche und Abläufe können sich ändern. Als KI kann Turny sich irren, prüfe wichtige Aussagen darum im Material.', 'Im <a href="schaufenster.html?sprache=de">Schaufenster</a> kannst du Turned ausprobieren, ohne Konto. Du gehst durch eine ganze Session zum Thema Brotbacken. Turnys Antworten sind aufgezeichnet, und deine sind schon vorbereitet.'], b: ['Der Quellcode ist offen und liegt auf GitHub. Der Server im Keller führt dich dorthin.', '<small class="q">Musik: <a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100162" target="_blank" rel="noopener">"Meditation Impromptu 02"</a> von Kevin MacLeod, incompetech.com, Lizenz <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a></small>', '<small class="q">Texte im Schaufenster: "The Sourdough Framework" von Hendrik Kleinwächter, <a href="https://github.com/hendricius/the-sourdough-framework" target="_blank" rel="noopener">Quelle</a>, Lizenz <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a></small>'] },
  ] },
  { t: 'Für Institutionen', f: '#b8553a', e: '#6b3a28', k: [
    { z: 'Angebot', t: 'Turned für eure Lernenden', u: 'geplant', a: ['Turned soll es auch für Schulen, Hochschulen und Kursanbieter geben, deren Lernende am Ende eine Prüfung ablegen. Dieses Angebot ist geplant. Zuerst suchen wir Partner für einen Pilotversuch.', 'Lernende nutzen KI ohnehin. Ein gewöhnlicher Chat liefert ihnen die fertige Antwort. Turny lässt sie die Antwort selbst finden, mit den Unterlagen aus eurem Unterricht.'], b: ['<b>Das hätte eure Institution davon</b>', '<ul><li>Lernende üben mit eurem Material und finden ihre Fächer fertig eingerichtet vor.</li><li>Antworten verweisen auf die Seite im Skript und lassen sich nachprüfen.</li><li>Ihr seht für den ganzen Kurs, welche Lernziele noch nicht sitzen.</li><li>Der Zugang läuft über eine Lizenz der Institution. Lernende bezahlen nichts.</li></ul>'] },
    { z: 'Unterricht', t: 'Was Lehrende davon haben', u: 'geplant', a: ['<b>Du bestimmst, womit gelernt wird.</b> Du hinterlegst dein Skript und legst die Lernziele fest. Turny fragt die Lernenden entlang dieser Ziele ab.', '<b>Du siehst, wo der Kurs steht.</b> Eine Auswertung zeigt, bei welchen Lernzielen viele hängen bleiben. Du kannst das Thema vor der Prüfung noch einmal aufnehmen.'], b: ['<b>Lernende üben unbeobachtet.</b> Du siehst nur Ergebnisse des ganzen Kurses und keine Antworten einzelner Personen. Wer übt, soll Fehler machen können, ohne dass jemand zuschaut.', '<b>Turny ersetzt deinen Unterricht nicht.</b> Turny übernimmt das Abfragen zwischen den Stunden. Erklären, Diskutieren und Bewerten bleiben bei dir.'] },
    { z: 'Datenschutz', t: 'Wohin die Daten gehen', u: 'heute und geplant', a: ['<b>Heute, in der Betaversion:</b> Texte und Teile der Unterlagen gehen zur Verarbeitung an KI-Anbieter, auch in den USA. Vertrauliche Unterlagen und Personendaten gehören darum nicht hinein.'], b: ['<b>Geplant für Institutionen:</b> Das Sprachmodell läuft in einem europäischen Rechenzentrum, und ein Vertrag regelt die Bearbeitung der Daten. Weil der Code offen ist, kann eure Informatik prüfen, was mit den Daten geschieht.'] },
    { z: 'Pilot', t: 'So könnte ein Pilot ablaufen', u: 'geplant', a: ['<ol><li>Wir wählen zusammen einen Kurs und klären Datenschutz und Ziele.</li><li>Wir richten die Unterlagen und Lernziele ein und zeigen den Lehrenden die Plattform.</li><li>Die Lernenden arbeiten damit bis zur Prüfung.</li><li>Wir werten gemeinsam aus, und ihr entscheidet, ob es weitergeht.</li></ol>'], b: ['<b>Noch offen:</b> die Anbindung an Lernplattformen wie Moodle und die Anmeldung mit dem Konto der Institution.', 'Fragen oder Interesse an einem Pilot: <a href="mailto:info@turned.ch">info@turned.ch</a>'] },
  ] },
],
},
en: {
  titel: 'Turned: The AI tutor that asks instead of answering',
  beschreibung: 'Turned is a learning platform with an AI tutor. Turny asks you questions about your own material, gives hints and names the page in the PDF. Demo without an account.',
  musik: 'Music',
  musikAn: 'Music on',
  musikAus: 'Music off',
  tuerMusik: 'Open the door, with music',
  tuerStill: 'without music',
  buchAuf: 'Open the book',
  buchZu: 'Close the book',
  bildGross: 'Press the picture to enlarge it.',
  zumSchaufenster: 'Try Turned',
  code: 'Source code on GitHub',
  quellcode: 'Source code',
  hinauf: 'Up',
  hinunter: 'Down',
  mehr: 'More',
  codeZettel: ['Code on', 'GitHub'], stock: ['Study', 'Main floor', 'Archive', 'Basement'],
  werk: '<a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100162" target="_blank" rel="noopener">"Meditation Impromptu 02", Kevin MacLeod</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.en" target="_blank" rel="noopener">CC BY 4.0</a>',
  blasen: {
  tuer: ['Welcome to Turned!', '<p>I\'m Turny, your AI tutor that makes you think for yourself. My motto: Friction is the feature.</p><p>Download the app so I can give you the best support as you study your material.</p>'],
  lernraum: ['Think you understand what you\'ve learned?', '<p>Then explain it to me. Explaining shows you where the gaps are. Many people only test themselves right before the exam, when there is no time left to close them.</p><p>Come down one floor and I\'ll show you how I support your learning.</p>'],
  hauptstock: ['We\'ll go through your material together:', '<p>I ask you questions and give you a hint when you get stuck.</p><p>You\'ll find more information in the two books.</p><p>The free program to download is one floor down in the archive.</p>'],
  archiv: ['Get Turned here.', '<p>Open the box that matches your device.</p><p>You\'ll find more about this beta version in the drawers.</p>'],
  keller: ['Turned is open source', '<p>Anyone can read and download the code for free.</p><p>Click the server to go to the source code.</p>'],
},
  archiv: {
    herunterladen: 'Download', boxAuf: 'Open the box', schliessen: 'Close', beta: 'Beta', baldDa: 'Coming soon',
    laeuft: 'The download is starting. Further down you can read how to open Turned.',
    handy: 'Turned runs on a computer, there is no program for the phone.', teilen: 'Send myself the link', teilenOhne: 'Open turned.ch on a computer',
    erstesMal: 'How to open Turned for the first time',
    verweis: 'What you should know about the beta version, AI access and your data is in the drawers in the archive.',
    demoTitel: 'Try it first', demoText: 'The demo shows a session in the browser. You do not need an account and install nothing.', demo: 'Open the demo',
    boxen: {
      win: { name: 'Windows', titel: 'Turned for Windows', braucht: 'Windows 10 or 11, 64-bit processor from Intel or AMD, about 2 GB of free space.', dateien: [['win', 'Download']],
        warnung: 'Windows warns you about the program because it has no signature. A signature is a paid proof of who published a program.',
        schritte: [`Open the file <b>Turned-Setup-${DOWNLOAD.version}.exe</b>.`, 'Windows shows "Windows protected your PC". Click "More info", then "Run anyway".', 'Click "Install" and at the end "Finish". Turned opens if you leave the tick.', 'Create your account. Turned shows you a start password once, copy it.', 'Connect a language model: your Claude plan, your ChatGPT plan or an API key.'] },
      mac: { name: 'Mac', titel: 'Turned for Mac', braucht: 'macOS 13 or later, about 2 GB of free space. Nobody has tested this program on a Mac yet.', dateien: [['mac', 'Download for Apple chip'], ['intel', 'Download for Intel']],
        chip: { frage: 'Which Mac do you have?', weg: 'On your Mac, click the apple at the top left, then "About This Mac". Does it say Apple or Intel?', fenster: 'About This Mac', zeilen: [['Chip', 'Apple', 'M2'], ['Processor', 'Intel', 'Core i5']] },
        warnung: 'macOS blocks the program the first time you open it, because Apple has not checked it. This check needs a paid account with Apple.',
        schritte: ['Unpack the file and move "Turned" to the "Applications" folder.', 'Open Turned once. macOS blocks it. Close the message without moving the program to the Trash.', 'Open "System Settings", "Privacy & Security" and click "Open Anyway" next to Turned.', 'Create your account. Turned shows you a start password once, copy it.', 'Connect a language model: your Claude plan, your ChatGPT plan or an API key.'] },
    },
    faecher: [
      ['Beta version', `<p>Turned ${DOWNLOAD.version} is still in development. It can contain errors, and the way it works can change.</p>`],
      ['AI access', '<p>Turny needs a language model, the AI that answers. You choose one of three ways:</p><ul><li><b>Claude plan.</b> Turned uses your plan through Claude Code, a program from Anthropic. If it is not on your computer, Turned downloads it when you ask for it. You sign in at Anthropic, Turned does not see your login. It is not clearly regulated whether Anthropic allows this use in third-party programs.</li><li><b>ChatGPT plan.</b> You sign in at OpenAI with your ChatGPT account, and the usage counts towards your plan. This way has not been tested with a real plan yet.</li><li><b>API key.</b> This is a password that you create at a provider such as Anthropic, OpenAI, Google or Mistral. The provider charges you for the usage.</li></ul><p>The microphone, web search and search by meaning need their own API key, even with a plan.</p>'],
      ['Your data', '<p>Your account, material and learning progress are stored unencrypted on your computer. To answer, texts and parts of your material go to the AI provider, including in the USA. Confidential material and patient data do not belong in it.</p>'],
      ['New versions', '<p><b>Windows:</b> Turned tells you about a new version. After your click, it installs the version and opens again.</p><p><b>Mac:</b> Turned tells you about a new version. You download the file and replace Turned in "Applications".</p><p>Your data stays.</p>'],
    ],
  },
  buecher: [
  { t: 'For learners', f: '#1f6a5a', e: '#5f3e26', k: [
    { z: 'Audience', t: 'Who learns with Turny', a: ['Turned is a learning platform in the browser with an AI tutor called Turny. It is made for adults who are studying for an exam and have their own material, such as lecture notes or slides as PDF.', 'Many people read this material several times and only notice in the exam what is missing. If you know this from yourself, Turned is built for you.'], b: ['You do not need to know anything about study techniques, and you do not have to write prompts, which are instructions for the AI. You upload your material, and Turny takes you through it step by step.', 'If you prefer not to learn alone, you can connect with other learners in Turned.'] },
    { z: 'Steps', t: 'A session with Turny', bild: ['session.png', 'A session in the app, here in German: Turny checks your answer point by point and marks the passage in the material in yellow. The next question is on the right.'], a: ['You create a topic and upload your PDFs. Turny suggests learning goals, and you choose the ones that apply to you.', 'In a session Turny asks you questions about each step. If you are wrong, you get a hint and try again. Turny does not give away the solution straight away.'], b: ['Turny names the page in your material that a statement is based on. One click opens it next to the conversation.', 'At the end you retell in your own words what you have understood. This becomes your notes and flashcards, which Turned shows you again later.'] },
    { z: 'Research', t: 'Why Turny asks', a: ['When you reread a text, you recognise it. That feels like knowing it. Roediger and Karpicke compared this in 2006: a week later, students who had recalled a text from memory knew more of it than those who had read it several times. After five minutes it was still the other way round.', '<small class="q">Psychological Science, 2006. <a href="https://pubmed.ncbi.nlm.nih.gov/16507066/" target="_blank" rel="noopener">Read the study</a></small>'], b: ['An AI that answers everything takes this practice away from you. In an experiment with almost 1000 teenagers in Turkey, one group practised mathematics with an ordinary AI chat. In the exam without AI it scored 17 percent lower than the group that never had an AI. With an AI tutor that had guardrails, this disadvantage largely disappeared.', '<small class="q">Bastani and others, PNAS, 2025. <a href="https://doi.org/10.1073/pnas.2422633122" target="_blank" rel="noopener">Read the study</a></small>', 'That is why Turny asks first. It takes more effort, and that is intended: Friction is the feature. Whether Turned itself improves learning has not been studied yet.'] },
    { z: 'Beta version', t: 'What already works today', bild: ['startseite.png', 'The start page of the app with made-up sample data, here in German.'], a: ['Turned is a beta version and still in development. The interface and the way it works can change. Turny is an AI and can be wrong, so check important statements in your material.', 'In the <a href="schaufenster.html?sprache=en">showcase</a> you can try Turned without an account. You go through a whole session on baking bread. Turny\'s replies are recorded, and yours are already prepared.'], b: ['The source code is open and available on GitHub. The server in the basement takes you there.', '<small class="q">Music: <a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100162" target="_blank" rel="noopener">"Meditation Impromptu 02"</a> by Kevin MacLeod, incompetech.com, licence <a href="https://creativecommons.org/licenses/by/4.0/deed.en" target="_blank" rel="noopener">CC BY 4.0</a></small>', '<small class="q">Texts in the showcase: "The Sourdough Framework" by Hendrik Kleinwächter, <a href="https://github.com/hendricius/the-sourdough-framework" target="_blank" rel="noopener">source</a>, licence <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.en" target="_blank" rel="noopener">CC BY-SA 4.0</a></small>'] },
  ] },
  { t: 'For institutions', f: '#b8553a', e: '#6b3a28', k: [
    { z: 'Offer', t: 'Turned for your learners', u: 'planned', a: ['Turned is also meant for schools, universities and course providers whose learners take an exam at the end. This offer is planned. First we are looking for partners for a pilot.', 'Learners use AI anyway. An ordinary chat gives them the finished answer. Turny lets them find the answer themselves, with the material from your classes.'], b: ['<b>What your institution would get</b>', '<ul><li>Learners practise with your material and find their subjects already set up.</li><li>Answers refer to the page in the lecture notes and can be checked.</li><li>You see for the whole course which learning goals are not secure yet.</li><li>Access runs through a licence of the institution. Learners pay nothing.</li></ul>'] },
    { z: 'Teaching', t: 'What teachers get out of it', u: 'planned', a: ['<b>You decide what is used for learning.</b> You add your lecture notes and set the learning goals. Turny questions the learners along these goals.', '<b>You see where the course stands.</b> An overview shows which learning goals many learners are stuck on. You can take up the topic again before the exam.'], b: ['<b>Learners practise unobserved.</b> You only see results for the whole course and no answers from individual people. Anyone who practises should be able to make mistakes without being watched.', '<b>Turny does not replace your teaching.</b> Turny takes over the questioning between lessons. Explaining, discussing and grading stay with you.'] },
    { z: 'Privacy', t: 'Where the data goes', u: 'today and planned', a: ['<b>Today, in the beta version:</b> Texts and parts of the material go to AI providers for processing, including in the USA. Confidential material and personal data therefore do not belong in it.'], b: ['<b>Planned for institutions:</b> The language model runs in a European data centre, and a contract governs how the data is processed. Because the code is open, your IT department can check what happens to the data.'] },
    { z: 'Pilot', t: 'How a pilot could run', u: 'planned', a: ['<ol><li>We choose a course together and settle data protection and goals.</li><li>We set up the material and learning goals and show the platform to the teachers.</li><li>The learners work with it until the exam.</li><li>We evaluate it together, and you decide whether it continues.</li></ol>'], b: ['<b>Still open:</b> the connection to learning platforms such as Moodle and signing in with the account of the institution.', 'Questions or interest in a pilot: <a href="mailto:info@turned.ch">info@turned.ch</a>'] },
  ] },
],
},
};

// Ticket 532: dieselben Texte als gewöhnliches HTML, für Suchmaschinen und Vorleseprogramme. Der Bau schreibt sie deutsch
// in index.html, damit sie ohne Skript dastehen. Beim Sprachwechsel setzt die Seite sie neu.
window.TEXTFASSUNG = X => {
  const [tuer, ...stock] = [X.blasen.tuer, X.blasen.lernraum, X.blasen.hauptstock, X.blasen.archiv, X.blasen.keller], A = X.archiv;
  const html = `<h1>${X.titel}</h1>${tuer[1]}<p><a href="schaufenster.html">${X.zumSchaufenster}</a></p>`
    + stock.map(([titel, text]) => `<h2>${titel}</h2>${text}`).join('')
    + Object.values(A.boxen).map(b => `<h2>${b.titel}</h2><p>${b.braucht}</p>${b.chip ? `<h3>${b.chip.frage}</h3><p>${b.chip.weg}</p>` : ''}<p>${b.dateien.map(([d, name]) => DOWNLOAD[d] ? `<a href="${DOWNLOAD[d]}">${name}</a>` : `${name}: ${A.baldDa}`).join(', ')}</p><h3>${A.erstesMal}</h3><p>${b.warnung}</p><ol>${b.schritte.map(s => `<li>${s}</li>`).join('')}</ol>`).join('')
    + A.faecher.map(([titel, text]) => `<h3>${titel}</h3>${text}`).join('')
    + X.buecher.map(b => `<h2>${b.t}</h2>` + b.k.map(k => `<h3>${k.t}${k.u ? ` (${k.u})` : ''}</h3>`
      + [...k.a, ...k.b].map(a => /^<(ul|ol)/.test(a) ? a : `<p>${a}</p>`).join('')).join('')).join('');
  // Die Fassung ist unsichtbar, darum springt die Tabulatortaste nicht in ihre Links.
  return html.replaceAll('<a ', '<a tabindex="-1" ');
};
