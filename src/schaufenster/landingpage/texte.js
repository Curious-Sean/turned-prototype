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
// Ticket 720: Linux gibt es ab 0.9.0, vorher steht dort "Folgt bald".
if (/^(0\.(9|\d\d+)|[1-9]\d*)\./.test(DOWNLOAD.version)) DOWNLOAD.linux = `${RELEASE}Turned-${DOWNLOAD.version}-Linux.deb`;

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
  bildGross: 'Klick auf das Bild, um es zu vergrössern.',
  zumSchaufenster: 'Turned ausprobieren',
  code: 'Quellcode auf GitHub',
  quellcode: 'Quellcode',
  stockwerke: 'Stockwerke',
  hinauf: 'Hinauf',
  hinunter: 'Hinunter',
  mehr: 'Mehr',
  codeZettel: ['Code auf', 'GitHub'], stock: ['Lernraum', 'Hauptstock', 'Archiv', 'Keller'],
  werk: '<a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100162" target="_blank" rel="noopener">"Meditation Impromptu 02", Kevin MacLeod</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>',
  blasen: {
  tuer: ['Willkommen bei Turned!', '<p>Ich bin Turny, dein KI-Tutor, der dich selbst denken lässt, nach dem Motto: Friction is the feature.</p><p>Lade die App herunter, damit ich dich beim Lernen mit deinen Unterlagen optimal unterstützen kann.</p>'],
  lernraum: ['Du denkst, du verstehst das Gelernte?', '<p>Dann erklär es mir. Beim Erklären merkst du, wo noch Wissenslücken sind. Viele fragen sich erst kurz vor der Prüfung ab. Dann ist es oft zu spät, um Fehlendes noch zu lernen.</p><p>Komm einen Stock tiefer, dort zeige ich dir, wie ich dich beim Lernen unterstütze.</p>'],
  hauptstock: ['Wir gehen deine Unterlagen zusammen durch:', '<p>Ich stelle dir Fragen und gebe dir einen Hinweis, wenn du nicht weiterkommst.</p><p>Mehr Informationen stehen in den zwei Büchern.</p><p>Das kostenlose Programm zum Herunterladen findest du einen Stock tiefer im Archiv.</p>'],
  archiv: ['Hier bekommst du Turned.', '<p>Öffne die Box, die zu deinem Gerät passt.</p><p>In den Schubladen steht, wie du Turny mit einer KI verbindest, auch kostenlos, und was mit deinen Daten geschieht.</p>'],
  keller: ['Turned ist Open Source', '<p>Jede Person kann den Code kostenlos nachlesen und herunterladen.</p><p>Klicke auf den Server, um zum Quellcode zu gelangen.</p>'],
},
  archiv: {
    herunterladen: 'Herunterladen', boxAuf: 'Box öffnen', schliessen: 'Schliessen', beta: 'Beta', baldDa: 'Folgt bald',
    laeuft: 'Der Download startet. Weiter unten steht, wie du Turned öffnest.',
    handy: 'Turned läuft nur auf einem Computer und nicht auf dem Handy.', teilen: 'Link an mich schicken', teilenOhne: 'turned.ch am Computer öffnen',
    erstesMal: 'So öffnest du Turned zum ersten Mal',
    verweis: 'Turned ist noch in Entwicklung. Es kann Fehler haben, und Abläufe können sich noch ändern.',
    demoTitel: 'Zuerst ausprobieren', demoText: 'Die Demo zeigt eine Session im Browser. Du brauchst kein Konto und installierst nichts.', demo: 'Demo öffnen',
    // Pflichtnachweis der Lizenz, steht nur hier und in der App
    demoQuelle: 'Texte in der Demo: "The Sourdough Framework" von Hendrik Kleinwächter, <a href="https://github.com/hendricius/the-sourdough-framework" target="_blank" rel="noopener">Quelle</a>, Lizenz <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a>',
    boxen: {
      win: { name: 'Windows', titel: 'Turned für Windows', braucht: 'Windows 10 oder 11, 64-Bit-Prozessor von Intel oder AMD, rund 2 GB freier Platz.', dateien: [['win', 'Herunterladen']],
        warnung: 'Windows warnt dich beim Öffnen, weil Turned noch keine Signatur hat. Das ist ein kostenpflichtiger Nachweis, von wem ein Programm stammt.',
        schritte: [`Öffne die Datei <b>Turned-Setup-${DOWNLOAD.version}.exe</b>.`, 'Windows zeigt "Der Computer wurde durch Windows geschützt". Klick auf "Weitere Informationen", dann auf "Trotzdem ausführen".', 'Klick auf "Installieren" und am Ende auf "Fertig".', 'Verbinde ein Sprachmodell. Die Schublade "KI-Zugang" zeigt dir, wie das geht.'] },
      mac: { name: 'Mac', titel: 'Turned für Mac', braucht: 'macOS 13 oder neuer, rund 2 GB freier Platz. Turned wurde noch nicht auf einem echten Mac getestet.', dateien: [['mac', 'Herunterladen für Apple-Chip'], ['intel', 'Herunterladen für Intel']],
        // Ticket 640: Woran man erkennt, welche Datei passt. Je Datei die Zeile, wie macOS sie zeigt.
        chip: { frage: 'Welchen Mac hast du?', weg: 'Klick auf deinem Mac oben links auf den Apfel, dann auf "Über diesen Mac". Steht dort Apple oder Intel?', fenster: 'Über diesen Mac', zeilen: [['Chip', 'Apple', 'M2'], ['Prozessor', 'Intel', 'Core i5']] },
        warnung: 'macOS blockiert das Programm beim ersten Öffnen, weil Apple es nicht geprüft hat. Für diese Prüfung braucht es ein bezahltes Konto bei Apple.',
        schritte: ['Entpacke die Datei und zieh "Turned" in den Ordner "Programme".', 'Öffne Turned einmal. macOS blockiert es. Schliess die Meldung, ohne das Programm in den Papierkorb zu legen.', 'Öffne "Systemeinstellungen", "Datenschutz & Sicherheit" und klick bei Turned auf "Dennoch öffnen".', 'Verbinde ein Sprachmodell. Die Schublade "KI-Zugang" zeigt dir, wie das geht.'] },
      linux: { name: 'Linux', titel: 'Turned für Linux', braucht: 'Ubuntu, Debian oder Linux Mint, 64-Bit-Prozessor von Intel oder AMD, rund 2 GB freier Platz. Turned wurde noch nicht auf einem echten Linux-Computer getestet.', dateien: [['linux', 'Herunterladen (.deb)']],
        warnung: 'Du installierst Turned im Terminal. Das ist ein Fenster, in dem du Befehle eintippst.',
        schritte: ['Öffne den Ordner mit der geladenen Datei, meist "Downloads". Klick mit der rechten Maustaste auf eine freie Stelle und dann auf "Im Terminal öffnen".', `Gib diesen Befehl ein und drück Enter:<br><code>sudo apt install ./Turned-${DOWNLOAD.version}-Linux.deb</code><br>Gib danach das Passwort deines Computers ein. Beim Tippen siehst du nichts, das ist normal.`, 'Öffne "Turned" bei deinen Programmen.', 'Verbinde ein Sprachmodell. Die Schublade "KI-Zugang" zeigt dir, wie das geht.'] },
    },
    // Was für alle Geräte gilt. Was nur ein Gerät betrifft, steht oben in seiner Box, nichts steht doppelt.
    faecher: [
      ['KI-Zugang', '<p>Turny braucht ein Sprachmodell. Das ist die KI, die seine Fragen und Antworten schreibt. Du verbindest es auf einem dieser Wege:</p><ul><li><b>Kostenlos mit OpenRouter.</b> OpenRouter vermittelt KI-Modelle, einige davon gratis. Du erstellst dort ein Konto und einen API-Schlüssel, eine Art Passwort für Turned. In Turned wählst du dann ein Modell mit "free" im Namen, zum Beispiel Nemotron 3.5 Super VL, das auch Bilder erkennt. Gratis sind 50 Anfragen pro Tag. Sie sind oft langsam oder brechen ab, und manche andere Modelle erkennen keine Bilder. Die Anbieter dieser Modelle können mit deinen Eingaben trainieren.</li><li><b>Bezahltes Claude-Abo.</b> Turned nutzt es über Claude Code, ein Programm von Anthropic. Fehlt es auf deinem Computer, lädt Turned es auf Wunsch. Deine Anmeldung sieht Turned nicht. Ob Anthropic diese Nutzung in fremden Programmen erlaubt, ist nicht klar geregelt.</li><li><b>Bezahltes ChatGPT-Abo.</b> Du meldest dich mit deinem Konto bei OpenAI an. Mit einem echten Abo ist das noch nicht getestet.</li><li><b>API-Schlüssel eines anderen Anbieters</b>, etwa Anthropic, OpenAI, Google oder Mistral. Du bezahlst, was du verbrauchst.</li></ul><p><b>Suche.</b> Turned sucht in deinen Unterlagen nach dem genauen Wort. In den Einstellungen kannst du die Suche nach Bedeutung einschalten. Wer "Auto" sucht, findet dann auch "Fahrzeug". Dafür brauchst du einen weiteren API-Schlüssel.</p><p><b>Mikrofon.</b> Dafür brauchst du keinen Schlüssel. Du lädst in Turned ein Modell auf deinen Computer.</p>'],
      ['Deine Daten', '<p>Konto, Unterlagen und Lernstand liegen unverschlüsselt auf deinem Computer. Zum Antworten gehen Texte und Teile deiner Unterlagen an den KI-Anbieter, auch in die USA. Lade darum nichts Vertrauliches und keine Patientendaten hoch.</p>'],
      ['Neue Versionen', '<p><b>Windows:</b> Turned meldet eine neue Version. Nach deinem Klick installiert es sie und öffnet sich wieder.</p><p><b>Mac:</b> Turned meldet eine neue Version. Du lädst die Datei und ersetzt Turned im Ordner "Programme".</p><p><b>Linux:</b> Turned meldet eine neue Version. Du lädst die Datei und installierst sie wie beim ersten Mal.</p><p>Deine Daten bleiben dabei erhalten.</p>'],
    ],
  },
  buecher: [
  { t: 'Für Lernende', f: '#1f6a5a', e: '#5f3e26', k: [
    { z: 'Zielgruppe', t: 'Wer mit Turny lernt', a: ['Turned ist ein Lernprogramm für deinen Computer. Darin lernst du mit Turny, einem KI-Tutor, der dir Fragen zu deinen eigenen Unterlagen stellt. Das können Skripte sein oder Folien als PDF.', 'Viele lesen ihre Unterlagen mehrmals durch und merken erst in der Prüfung, was fehlt. Kennst du das? Dann ist Turned für dich gemacht.'], b: ['Turned ist für Erwachsene, die für eine Prüfung lernen oder etwas für die Praxis verstehen wollen. Es eignet sich für alles, was du durch Erklären, Abfragen und Üben lernst. Fahrradfahren lernst du damit nicht.', 'Du musst keine Lerntechniken kennen und keine Anweisungen für die KI schreiben. Du lädst deine Unterlagen hoch, und Turny führt dich Schritt für Schritt hindurch.'] },
    { z: 'Ablauf', t: 'Eine Session mit Turny', bild: ['session.png', 'Eine Session in der App: Turny prüft deine Antwort Punkt für Punkt und markiert die passende Stelle im Material gelb. Rechts steht die nächste Frage.'], a: ['Du legst ein Thema an und lädst deine PDFs hoch. Turny schlägt dazu Lernziele vor, also was du am Ende können sollst. Du wählst aus, welche für dich gelten. Daraus macht er einen Plan, in dem die Grundlagen zuerst kommen.', 'Bevor Turny etwas erklärt, fragt er nach deiner Vermutung. So merkst du, was du schon weisst und worauf du bei der Erklärung achten musst. Dann erklärt er dir einen kleinen Teil des Themas, zum Beispiel warum ein Teig aufgeht, und stellt dir eine Frage dazu. Erst danach kommt der nächste Teil.'], b: ['Am Ende erzählst du in eigenen Worten nach, was du verstanden hast. Turny zeigt dir, was noch gefehlt hat.'] },
    { z: 'Hilfe', t: 'Wenn du nicht weiterkommst', a: ['Schreib einfach, was du weisst, oder klick auf "Weiss nicht". Turny gibt dir einen Hinweis, und du versuchst es noch einmal. Die Lösung verrät der Hinweis nicht. Turny vergleicht zum Beispiel mit einem ähnlichen Fall oder knüpft an das an, was du schon richtig hast.', 'Kommst du auch nach mehreren Hinweisen nicht weiter, zeigt dir Turny ein ähnliches Beispiel oder die Stelle im Material. Danach erklärst du es in eigenen Worten.'], b: ['Bei deinen Antworten gibst du an, wie sicher du bist. So merkst du, wo du dich sicher fühlst und trotzdem falschliegst.', 'Turny nennt die Seite in deinem Material, auf die sich eine Aussage stützt. Ein Klick öffnet sie neben dem Gespräch. Was nicht in deinem Material steht, trägt den Vermerk "ohne Beleg".', 'Eine KI kann sich irren. Prüfe wichtige Aussagen darum auf der genannten Seite.'] },
    { z: 'Wiederholen', t: 'Damit du es in der Prüfung noch weisst', bild: ['startseite.png', 'Die Startseite der App mit erfundenen Beispieldaten.'], a: ['Was du behalten willst, schickst du aus dem Gespräch in deine Mitschrift, das sind deine Notizen zur Session. Karteikarten schreibst du selbst, oder du bittest Turny darum. Du kannst jede Karte ändern.', 'Turned rechnet aus, wann du eine Karte wieder anschauen solltest. Eine Karte, die dir schwerfällt, kommt bald wieder. Eine, die du gut kannst, kommt erst nach längerer Zeit.'], b: ['Auf der Startseite siehst du, was du heute wiederholen solltest und welche Termine anstehen. Hast du nur 15 Minuten, bekommst du entsprechend wenige Karten.'] },
    { z: 'Forschung', t: 'Warum Turny fragt', a: ['Wer einen Text wieder liest, erkennt ihn wieder. Das fühlt sich an wie Wissen. Roediger und Karpicke haben 2006 verglichen: Studierende, die einen Text aus dem Gedächtnis wiedergaben, wussten eine Woche später mehr davon als jene, die ihn mehrmals lasen. Nach fünf Minuten war es noch umgekehrt.', '<small class="q">Psychological Science, 2006. <a href="https://pubmed.ncbi.nlm.nih.gov/16507066/" target="_blank" rel="noopener">Zur Studie</a></small>'], b: ['Eine KI, die alles beantwortet, nimmt dir diese Übung ab. In einem Versuch mit knapp 1000 Jugendlichen in der Türkei übte eine Gruppe Mathematik mit einem gewöhnlichen KI-Chat. In der Prüfung ohne KI schnitt sie 17 Prozent schlechter ab als die Gruppe, die nie eine KI hatte. Bei einem KI-Tutor, dessen Anweisungen das Lernen schützen sollten, blieb dieser Nachteil weitgehend aus.', '<small class="q">Bastani und andere, PNAS, 2025. <a href="https://doi.org/10.1073/pnas.2422633122" target="_blank" rel="noopener">Zur Studie</a></small>', 'Darum fragt Turny zuerst. Das ist anstrengender, und das ist Absicht: Friction is the feature. Ob Turned selbst das Lernen verbessert, ist noch nicht untersucht.'] },
  ] },
  { t: 'Für Institutionen', f: '#b8553a', e: '#6b3a28', k: [
    { z: 'Idee', t: 'Turned für eure Lernenden', u: 'eine Idee', a: ['Turned ist heute eine App für einzelne Lernende. Wir überlegen, ob es auch zu Schulen, Hochschulen und Kursanbietern passt, deren Lernende am Ende eine Prüfung ablegen. Das kann die Ausbildung im Rettungsdienst sein, die Matura für Erwachsene oder ein Kurs für eine Berufsprüfung.', 'Lernende nutzen KI ohnehin. Ein gewöhnlicher Chat liefert ihnen die fertige Antwort. Turny lässt sie die Antwort selbst finden, mit den Unterlagen aus eurem Unterricht.'], b: ['<b>Was eure Institution davon haben könnte</b>', '<ul><li>Die Fächer wären fertig eingerichtet. Lernende müssten keine Unterlagen zusammensuchen und könnten gleich anfangen.</li><li>Alle würden mit demselben geprüften Material üben. Zu Turnys Aussagen steht die Seite im Skript.</li><li>Der Zugang könnte über die Institution laufen, und Lernende würden nichts bezahlen.</li></ul>', 'Das ist eine Idee, kein fester Plan. Ob und wie wir sie umsetzen, hängt auch davon ab, wer sich dafür interessiert.'] },
    { z: 'Unterricht', t: 'Was Lehrende davon haben könnten', u: 'eine Idee', a: ['<b>Du bestimmst, womit gelernt wird.</b> Du hinterlegst dein Skript und legst die Lernziele fest. Turny schlägt Lernziele aus dem Skript vor, du streichst oder ergänzt. Danach fragt Turny die Lernenden zu diesen Lernzielen ab.', '<b>Du siehst, wo der Kurs steht.</b> Eine Auswertung zeigt, bei welchen Lernzielen viele hängen bleiben. Diese Themen kannst du vor der Prüfung noch einmal behandeln.'], b: ['<b>Lernende üben unbeobachtet.</b> Du siehst nur Ergebnisse des ganzen Kurses und keine Antworten einzelner Personen. Wer übt, soll Fehler machen können, ohne dass jemand zuschaut.', '<b>Turny ersetzt deinen Unterricht nicht.</b> Turny übernimmt das Abfragen zwischen den Stunden. Erklären, Diskutieren und Bewerten bleiben bei dir.'] },
    { z: 'Datenschutz', t: 'Wohin die Daten gehen', u: 'heute und als Idee', a: ['<b>Heute:</b> Turned läuft auf dem Computer der Lernenden. Unterlagen und Lernstand bleiben dort gespeichert.', 'Damit Turny antworten kann, gehen Texte und Teile der Unterlagen an einen KI-Anbieter, auch in die USA. Vertrauliche Unterlagen und Personendaten gehören darum nicht hinein.', 'Der Code der App ist offen. Eure Informatik kann selbst prüfen, was mit den Daten geschieht.'], b: ['<b>Für eine Institution</b> müsste der Datenschutz strenger sein. Denkbar ist ein Sprachmodell in einem europäischen Rechenzentrum und ein Vertrag, der regelt, wer welche Daten bearbeitet.', 'Das würden wir mit euch zusammen klären, bevor Lernende Turned nutzen.'] },
    { z: 'Kontakt', t: 'Meldet euch gerne', u: '', a: ['Könnt ihr euch vorstellen, Turned in einem Kurs zu nutzen? Oder habt ihr Fragen, Bedenken oder eine eigene Idee? Schreibt uns, auch wenn noch nichts konkret ist. Ein Gespräch verpflichtet euch zu nichts.', '<a href="mailto:info@turned.ch">info@turned.ch</a>'], b: ['<b>So könnte ein erster Versuch aussehen</b>', '<ol><li>Wir wählen zusammen einen Kurs und klären den Datenschutz.</li><li>Wir legen fest, woran wir erkennen, ob Turned hilft.</li><li>Die Lernenden arbeiten damit bis zur Prüfung.</li><li>Wir werten gemeinsam aus, und ihr entscheidet, ob es weitergeht.</li></ol>'] },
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
  bildGross: 'Click the picture to enlarge it.',
  zumSchaufenster: 'Try Turned',
  code: 'Source code on GitHub',
  quellcode: 'Source code',
  stockwerke: 'Floors',
  hinauf: 'Up',
  hinunter: 'Down',
  mehr: 'More',
  codeZettel: ['Code on', 'GitHub'], stock: ['Study', 'Main floor', 'Archive', 'Basement'],
  werk: '<a href="https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100162" target="_blank" rel="noopener">"Meditation Impromptu 02", Kevin MacLeod</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.en" target="_blank" rel="noopener">CC BY 4.0</a>',
  blasen: {
  tuer: ['Welcome to Turned!', '<p>I\'m Turny, your AI tutor that makes you think for yourself. My motto: Friction is the feature.</p><p>Download the app so I can give you the best support as you study your material.</p>'],
  lernraum: ['Think you understand what you\'ve learned?', '<p>Then explain it to me. Explaining shows you where the gaps are. Many people only test themselves right before the exam. By then it\'s often too late to learn what\'s missing.</p><p>Come down one floor and I\'ll show you how I support your learning.</p>'],
  hauptstock: ['We\'ll go through your material together:', '<p>I ask you questions and give you a hint when you get stuck.</p><p>You\'ll find more information in the two books.</p><p>The free program to download is one floor down in the archive.</p>'],
  archiv: ['Get Turned here.', '<p>Open the box that matches your device.</p><p>The drawers tell you how to connect Turny to an AI, also for free, and what happens to your data.</p>'],
  keller: ['Turned is open source', '<p>Anyone can read and download the code for free.</p><p>Click the server to go to the source code.</p>'],
},
  archiv: {
    herunterladen: 'Download', boxAuf: 'Open the box', schliessen: 'Close', beta: 'Beta', baldDa: 'Coming soon',
    laeuft: 'The download is starting. Further down you can read how to open Turned.',
    handy: 'Turned only runs on a computer, not on a phone.', teilen: 'Send myself the link', teilenOhne: 'Open turned.ch on a computer',
    erstesMal: 'How to open Turned for the first time',
    verweis: 'Turned is still in development. It may contain bugs, and the way things work may still change.',
    demoTitel: 'Try it first', demoText: 'The demo shows a session in the browser. No account, nothing to install.', demo: 'Open the demo',
    demoQuelle: 'Texts in the demo: "The Sourdough Framework" by Hendrik Kleinwächter, <a href="https://github.com/hendricius/the-sourdough-framework" target="_blank" rel="noopener">source</a>, licence <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.en" target="_blank" rel="noopener">CC BY-SA 4.0</a>',
    boxen: {
      win: { name: 'Windows', titel: 'Turned for Windows', braucht: 'Windows 10 or 11, 64-bit processor from Intel or AMD, about 2 GB of free space.', dateien: [['win', 'Download']],
        warnung: 'Windows shows a warning because Turned isn\'t signed yet. A signature is a paid certificate that proves who made a program.',
        schritte: [`Open the file <b>Turned-Setup-${DOWNLOAD.version}.exe</b>.`, 'Windows shows "Windows protected your PC". Click "More info", then "Run anyway".', 'Click "Install" and at the end "Finish".', 'Connect a language model. The drawer "AI access" shows you how.'] },
      mac: { name: 'Mac', titel: 'Turned for Mac', braucht: 'macOS 13 or later, about 2 GB of free space. Turned hasn\'t been tested on a real Mac yet.', dateien: [['mac', 'Download for Apple chip'], ['intel', 'Download for Intel']],
        chip: { frage: 'Which Mac do you have?', weg: 'On your Mac, click the apple at the top left, then "About This Mac". Does it say Apple or Intel?', fenster: 'About This Mac', zeilen: [['Chip', 'Apple', 'M2'], ['Processor', 'Intel', 'Core i5']] },
        warnung: 'macOS blocks the program the first time you open it, because Apple has not checked it. This check needs a paid account with Apple.',
        schritte: ['Unpack the file and move "Turned" to the "Applications" folder.', 'Open Turned once. macOS blocks it. Close the message without moving the program to the Trash.', 'Open "System Settings", "Privacy & Security" and click "Open Anyway" next to Turned.', 'Connect a language model. The drawer "AI access" shows you how.'] },
      linux: { name: 'Linux', titel: 'Turned for Linux', braucht: 'Ubuntu, Debian or Linux Mint, 64-bit processor from Intel or AMD, about 2 GB of free space. Turned hasn\'t been tested on a real Linux computer yet.', dateien: [['linux', 'Download (.deb)']],
        warnung: 'You install Turned in the terminal. That is a window where you type commands.',
        schritte: ['Open the folder with the downloaded file, usually "Downloads". Right-click an empty spot, then click "Open in Terminal".', `Type this command and press Enter:<br><code>sudo apt install ./Turned-${DOWNLOAD.version}-Linux.deb</code><br>Then enter your computer password. Nothing appears while you type, this is normal.`, 'Open "Turned" from your applications.', 'Connect a language model. The drawer "AI access" shows you how.'] },
    },
    faecher: [
      ['AI access', '<p>Turny needs a language model. That\'s the AI that writes the questions and replies. You connect it in one of these ways:</p><ul><li><b>Free with OpenRouter.</b> OpenRouter gives access to AI models, and some of them are free. You create an account and an API key there, a kind of password for Turned. In Turned, you then choose a model with "free" in its name, for example Nemotron 3.5 Super VL, which also reads images. You get 50 free requests per day. They are often slow or fail, and some other models can\'t read images. The providers of these models may train on your input.</li><li><b>Paid Claude plan.</b> Turned uses it through Claude Code, a program from Anthropic. If it is not on your computer, Turned downloads it when you ask for it. Turned does not see your login. It isn\'t clear whether Anthropic allows this use in third-party programs.</li><li><b>Paid ChatGPT plan.</b> You sign in at OpenAI with your account. This has not been tested with a real plan yet.</li><li><b>API key from another provider</b>, such as Anthropic, OpenAI, Google or Mistral. You pay for what you use.</li></ul><p><b>Search.</b> Turned searches your material for the exact word. In the settings you can turn on search by meaning. A search for "car" then also finds "vehicle". You need another API key for this.</p><p><b>Microphone.</b> You don\'t need a key for it. You download a model to your computer in Turned.</p>'],
      ['Your data', '<p>Your account, material and learning progress are stored unencrypted on your computer. To answer, texts and parts of your material go to the AI provider, including in the USA. So please don\'t upload anything confidential or any patient data.</p>'],
      ['New versions', '<p><b>Windows:</b> Turned tells you about a new version. Click once, and Turned installs it and restarts.</p><p><b>Mac:</b> Turned tells you about a new version. You download the file and replace Turned in "Applications".</p><p><b>Linux:</b> Turned tells you about a new version. You download the file and install it as you did the first time.</p><p>Your data is kept.</p>'],
    ],
  },
  buecher: [
  { t: 'For learners', f: '#1f6a5a', e: '#5f3e26', k: [
    { z: 'Audience', t: 'Who learns with Turny', a: ['Turned is a study app for your computer. You learn with Turny, an AI tutor that asks you questions about your own material, such as lecture notes or slides as PDFs.', 'Many people read their notes several times and only find out in the exam what they missed. Sound familiar? Then Turned is for you.'], b: ['Turned is for adults who are studying for an exam or want to understand something for their work. It suits anything you learn by explaining, answering questions and practising. It won\'t teach you to ride a bike.', 'You don\'t need to know any study techniques or write instructions for the AI. Upload your material, and Turny guides you through it step by step.'] },
    { z: 'Steps', t: 'A session with Turny', bild: ['session.png', 'A session in the app, here in German: Turny checks your answer point by point and marks the passage in the material in yellow.'], a: ['You create a topic and upload your PDFs. Turny suggests learning goals, which say what you should be able to do in the end. You choose the ones that apply to you. Turny turns them into a plan that starts with the basics.', 'Before Turny explains anything, it asks for your guess. That shows you what you already know and what to look out for in the explanation. Then Turny explains a small part of the topic, for example why dough rises, and asks you a question about it. Only then comes the next part.'], b: ['At the end, you retell what you\'ve understood. Turny shows you what was missing.'] },
    { z: 'Help', t: 'When you get stuck', a: ['Just write what you know, or click "Don\'t know". Turny gives you a hint, and you try again. The hint doesn\'t give the solution away. Turny might compare it with a similar case, or build on what you already got right.', 'If several hints don\'t help, Turny shows you a similar example or the passage in your material. Then you put it into your own words.'], b: ['With your answers, you say how sure you are. That shows you where you feel sure and are still wrong.', 'Turny names the page in your material that a statement is based on. One click opens it next to the conversation. Anything that isn\'t in your material is marked "no source".', 'An AI can be wrong. So check important statements on the page it names.'] },
    { z: 'Review', t: 'So you still know it in the exam', bild: ['startseite.png', 'The start page of the app with made-up sample data, here in German.'], a: ['You send whatever you want to keep from the conversation to your notes for the session. You write flashcards yourself, or ask Turny to write them. You can change every card.', 'Turned works out when you should look at a card again. A card you find hard comes back soon. One you know well comes back after a longer time.'], b: ['The start page shows what you should review today and which dates are coming up. If you only have 15 minutes, you get fewer cards.'] },
    { z: 'Research', t: 'Why Turny asks', a: ['When you reread a text, you recognise it, and that feels like knowing it. In 2006, Roediger and Karpicke put this to the test: a week later, students who had recalled a text from memory remembered more of it than those who had read it several times. After five minutes, it was still the other way round.', '<small class="q">Psychological Science, 2006. <a href="https://pubmed.ncbi.nlm.nih.gov/16507066/" target="_blank" rel="noopener">Read the study</a></small>'], b: ['An AI that answers everything does this practice for you. In an experiment with almost 1000 teenagers in Turkey, one group practised maths with an ordinary AI chat. In the exam without AI, it scored 17 percent lower than the group that never had AI. With an AI tutor whose instructions were designed to protect learning, this disadvantage largely disappeared.', '<small class="q">Bastani et al., PNAS, 2025. <a href="https://doi.org/10.1073/pnas.2422633122" target="_blank" rel="noopener">Read the study</a></small>', 'That\'s why Turny asks first. It takes more effort, and that\'s the point: Friction is the feature. Whether Turned itself improves learning has not been studied yet.'] },
  ] },
  { t: 'For institutions', f: '#b8553a', e: '#6b3a28', k: [
    { z: 'Idea', t: 'Turned for your learners', u: 'an idea', a: ['Today Turned is an app for individual learners. We are thinking about whether it also suits schools, universities and course providers whose learners take an exam at the end. That could be paramedic training, a school-leaving certificate for adults or a course for a professional exam.', 'Learners use AI anyway. An ordinary chat gives them the finished answer. Turny lets them find the answer themselves, with the material from your classes.'], b: ['<b>What your institution could get</b>', '<ul><li>The subjects would be set up already. Learners wouldn\'t have to collect material and could start right away.</li><li>Everyone would practise with the same checked material. Turny\'s statements come with the page in the lecture notes.</li><li>Access could run through the institution, and learners would pay nothing.</li></ul>', 'This is an idea, not a fixed plan. Whether and how we build it also depends on who is interested.'] },
    { z: 'Teaching', t: 'What teachers could get out of it', u: 'an idea', a: ['<b>You decide what is used for learning.</b> You add your lecture notes and set the learning goals. Turny suggests learning goals from the notes, and you remove or add some. Then Turny asks the learners questions about these learning goals.', '<b>You see where the course stands.</b> An overview shows which learning goals many learners are stuck on. You can go over these topics again before the exam.'], b: ['<b>Learners practise unobserved.</b> You only see results for the whole course and no answers from individual people. Anyone who practises should be able to make mistakes without being watched.', '<b>Turny does not replace your teaching.</b> Turny takes over the questioning between lessons. Explaining, discussing and grading stay with you.'] },
    { z: 'Privacy', t: 'Where the data goes', u: 'today and as an idea', a: ['<b>Today:</b> Turned runs on the learners\' own computers. Material and learning progress are stored there.', 'For Turny to answer, texts and parts of the material go to an AI provider, including in the USA. So confidential material and personal data do not belong in it.', 'The code of the app is open. Your IT department can check for itself what happens to the data.'], b: ['<b>For an institution</b> data protection would have to be stricter. One option is a language model in a European data centre and a contract that governs who processes which data.', 'We would settle this with you before learners use Turned.'] },
    { z: 'Contact', t: 'Get in touch', u: '', a: ['Can you imagine using Turned in a course? Or do you have questions, concerns or an idea of your own? Write to us, even if nothing is concrete yet. A conversation does not commit you to anything.', '<a href="mailto:info@turned.ch">info@turned.ch</a>'], b: ['<b>What a first trial could look like</b>', '<ol><li>We choose a course together and settle data protection.</li><li>We agree on how we will tell whether Turned helps.</li><li>The learners work with it until the exam.</li><li>We evaluate it together, and you decide whether it continues.</li></ol>'] },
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
