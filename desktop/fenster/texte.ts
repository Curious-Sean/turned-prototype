// Texte der Desktop-App ausserhalb von Turned: Startfenster, Menü, Meldungen (Ticket 585, 613). Die Sprache richtet sich
// nach dem System, denn vor dem Anmelden kennt die App die Sprache der Person nicht.
import type { Ablehnung, Schritt, Sicherungsgrund, Startfehlergrund } from "../dienst/nachrichten";

const MAC = process.platform === "darwin";

/** Einträge, die nur das Menü auf dem Mac hat. */
type MenueMac = "ueber" | "ausblenden" | "andereAusblenden" | "alleEinblenden" | "turnedBeenden" | "schliessen" | "fenster" | "minimieren" | "zoomen" | "alleNachVorn";

interface Texte {
  schritt: Record<Schritt, string>;
  ablehnung: Record<Ablehnung, string>;
  menue: Record<"datei" | "bearbeiten" | "ansicht" | "hilfe" | "passwort" | "wiederherstellen" | "daten" | "lizenzen" | "version" | "beenden" | "rueckgaengig" | "wiederholen" | "ausschneiden" | "kopieren" | "einfuegen" | "alles" | "neuLaden" | "groesser" | "kleiner" | "normal" | "vollbild" | MenueMac, string>;
  seite: Record<"titelKonto" | "textKonto" | "titelPasswort" | "textPasswort" | "name" | "namensregel" | "anlegen" | "zuruecksetzen" | "startpasswort" | "textStartpasswort" | "kopieren" | "kopiert" | "kopierenMisslungen" | "weiter" | "wiederherstellen" | "wiederherstellenText" | "sicherungWaehlen" | "sicherungPasswort" | "zurueck", string>;
  fehlerTitel: string;
  startfehler: Record<Startfehlergrund, string>;
  abgestuerzt: string;
  nochmals: string;
  protokoll: string;
  laufzeitTitel: string;
  laufzeit: string;
  laufzeitHolen: string;
  /** Ticket 660. */
  sicherung: Record<"ordnerWaehlen" | "ordnerInDaten" | "endung" | "stoppt" | "kopieren" | "pruefen" | "pruefenVorher" | "tauscht" | "gesichert" | "gesichertText" | "nichtGesichert" | "wiederhergestellt" | "wiederhergestelltText" | "nichtWiederhergestellt" | "angaben" | "abbrechen" | "zeigen" | "ok", string>;
  sicherungsgrund: Record<Sicherungsgrund, string>;
}

const de: Texte = {
  schritt: {
    datenbank: "Die Datenbank startet. Beim ersten Mal dauert das eine Weile.",
    sicherung: "Turned prüft deine Daten und sichert sie, falls die Fassung neu ist.",
    server: "Turned startet.",
  },
  ablehnung: {
    ungueltig: "Der Benutzername braucht 3 bis 30 Zeichen: Buchstaben von a bis z, Ziffern, Punkt und Unterstrich.",
    vergeben: "Diesen Benutzernamen gibt es schon.",
    unbekannt: "Diesen Benutzernamen gibt es nicht.",
    fehler: "Das hat nicht geklappt. Den Grund nennt das Protokoll im Datenordner.",
  },
  menue: {
    datei: "Datei", bearbeiten: "Bearbeiten", ansicht: "Ansicht", hilfe: "Hilfe",
    passwort: "Passwort vergessen …", wiederherstellen: "Aus Sicherung wiederherstellen …", daten: "Datenordner öffnen", lizenzen: "Lizenzen", version: "Version {version}", beenden: "Beenden",
    rueckgaengig: "Rückgängig", wiederholen: "Wiederholen", ausschneiden: "Ausschneiden", kopieren: "Kopieren", einfuegen: "Einfügen", alles: "Alles auswählen",
    neuLaden: "Neu laden", groesser: "Vergrössern", kleiner: "Verkleinern", normal: "Originalgrösse", vollbild: "Vollbild",
    ueber: "Über Turned", ausblenden: "Turned ausblenden", andereAusblenden: "Andere ausblenden", alleEinblenden: "Alle einblenden", turnedBeenden: "Turned beenden",
    schliessen: "Fenster schliessen", fenster: "Fenster", minimieren: "Im Dock ablegen", zoomen: "Zoomen", alleNachVorn: "Alle nach vorne bringen",
  },
  seite: {
    titelKonto: "Willkommen bei Turned",
    textKonto: "Leg dein Konto an. Es bleibt auf diesem Computer.",
    titelPasswort: "Passwort vergessen",
    textPasswort: "Turned erzeugt ein neues Startpasswort. Deine Dokumente und dein Lernstand bleiben.",
    name: "Benutzername",
    namensregel: "3 bis 30 Zeichen, a bis z, Ziffern, Punkt und Unterstrich",
    anlegen: "Konto anlegen",
    zuruecksetzen: "Passwort zurücksetzen",
    startpasswort: "Startpasswort",
    textStartpasswort: "Kopier das Startpasswort, es erscheint nur einmal. Beim Anmelden wählst du dein eigenes.",
    kopieren: "Kopieren",
    kopiert: "Kopiert",
    kopierenMisslungen: `Das Kopieren hat nicht geklappt. Markier das Startpasswort und kopier es selbst mit ${MAC ? "Cmd" : "Strg"}+C.`,
    weiter: "Weiter zum Anmelden",
    wiederherstellen: "Aus Sicherung wiederherstellen",
    wiederherstellenText: "Turned prüft zuerst die ganze Sicherung. Danach ersetzt sie alle Konten und Daten in diesem Turned. Was jetzt da ist, löscht Turned nicht, es verschiebt es in einen eigenen Ordner.",
    sicherungWaehlen: "Sicherung wählen …",
    sicherungPasswort: "Passwort der Sicherung",
    zurueck: "Zurück",
  },
  fehlerTitel: "Turned startet nicht",
  startfehler: {
    neuereDaten: "Deine Daten stammen von einer neueren Fassung von Turned. Installiere die neueste Fassung.",
    geheimnisse: "Diese Datei fehlt oder ist unvollständig. Ohne sie öffnet Turned deine Datenbank nicht. Stell sie aus einer Kopie wieder her:",
    datenbank: "Die Datenbank startet nicht. Den Grund nennt das Protokoll im Datenordner.",
    sonst: "Beim Start gab es einen Fehler. Deine Daten bleiben erhalten.",
  },
  abgestuerzt: "Turned hat unerwartet aufgehört. Was gespeichert ist, bleibt erhalten.",
  nochmals: "Noch einmal starten",
  protokoll: "Protokoll zeigen",
  laufzeitTitel: "Ein Baustein von Microsoft fehlt",
  laufzeit: "Turned braucht die \"Visual C++ Redistributable\" (x64) von Microsoft. Lade sie herunter, installiere sie und starte Turned noch einmal.",
  laufzeitHolen: "Bei Microsoft herunterladen",
  sicherung: {
    ordnerWaehlen: "Ordner für die Sicherungen",
    ordnerInDaten: "Dieser Ordner gehört zu den Daten von Turned. Wähl einen anderen, am besten auf einem anderen Datenträger.",
    endung: "Sicherung von Turned",
    stoppt: "Turned beendet Server und Datenbank.",
    kopieren: "Turned sichert deine Daten: {prozent} %",
    pruefen: "Turned liest die Sicherung zur Probe zurück: {prozent} %",
    pruefenVorher: "Turned prüft die Sicherung: {prozent} %",
    tauscht: "Turned setzt die Daten aus der Sicherung ein.",
    gesichert: "Die Sicherung ist fertig",
    gesichertText: "Turned hat sie zurückgelesen und geprüft. Ohne das Passwort lässt sie sich nicht öffnen.",
    nichtGesichert: "Es gibt keine neue Sicherung",
    wiederhergestellt: "Deine Daten sind wiederhergestellt",
    wiederhergestelltText: "Melde dich mit dem Konto aus der Sicherung an. Was vorher in Turned war, liegt in diesem Ordner. Lösch ihn, wenn du ihn nicht mehr brauchst:",
    nichtWiederhergestellt: "Die Sicherung ist nicht wiederhergestellt",
    angaben: "Sicherung vom {datum}, Turned {version}",
    abbrechen: "Abbrechen",
    zeigen: "Im Ordner zeigen",
    ok: "OK",
  },
  sicherungsgrund: {
    passwort: "Das Passwort passt nicht zu dieser Sicherung. Stimmt es sicher, ist der Anfang der Datei beschädigt.",
    beschaedigt: "Die Sicherung ist beschädigt oder unvollständig.",
    keineSicherung: "Diese Datei ist keine Sicherung von Turned.",
    anderesSystem: "Diese Sicherung stammt von einem anderen System, etwa von Windows statt vom Mac oder von einem Mac mit anderem Chip. Hier lässt sie sich nicht wiederherstellen. Es hat sich nichts geändert.",
    neuereFassung: "Diese Sicherung stammt von einer neueren Fassung von Turned. Installiere zuerst die neuste Fassung. Es hat sich nichts geändert.",
    aelteresPostgres: "Diese Sicherung stammt von einer älteren Fassung mit einer anderen Datenbank. Installiere zuerst die Fassung, die sie nennt. Es hat sich nichts geändert.",
    platz: "Der freie Platz reicht nicht. Ein USB-Stick im Format FAT32 fasst zudem keine Datei über 4 GB.",
    ordner: "Turned kann in den gewählten Ordner nicht schreiben. Steckt der Datenträger?",
    datenbank: "Die Datenbank aus der Sicherung startet auf diesem Computer nicht. Es hat sich nichts geändert.",
    abgebrochen: "Du hast abgebrochen.",
    fehler: "Das hat nicht geklappt. Den Grund nennt die Datei \"sicherung.log\" im Datenordner unter \"protokoll\".",
  },
};

const en: Texte = {
  schritt: {
    datenbank: "The database is starting. The first time takes a while.",
    sicherung: "Turned is checking your data and backs it up if this version is new.",
    server: "Turned is starting.",
  },
  ablehnung: {
    ungueltig: "The username needs 3 to 30 characters: letters from a to z, digits, dot and underscore.",
    vergeben: "This username already exists.",
    unbekannt: "This username does not exist.",
    fehler: "That did not work. The log in the data folder gives the reason.",
  },
  menue: {
    datei: "File", bearbeiten: "Edit", ansicht: "View", hilfe: "Help",
    passwort: "Forgotten password …", wiederherstellen: "Restore from backup …", daten: "Open data folder", lizenzen: "Licences", version: "Version {version}", beenden: "Quit",
    rueckgaengig: "Undo", wiederholen: "Redo", ausschneiden: "Cut", kopieren: "Copy", einfuegen: "Paste", alles: "Select all",
    neuLaden: "Reload", groesser: "Zoom in", kleiner: "Zoom out", normal: "Actual size", vollbild: "Full screen",
    ueber: "About Turned", ausblenden: "Hide Turned", andereAusblenden: "Hide others", alleEinblenden: "Show all", turnedBeenden: "Quit Turned",
    schliessen: "Close window", fenster: "Window", minimieren: "Minimize", zoomen: "Zoom", alleNachVorn: "Bring all to front",
  },
  seite: {
    titelKonto: "Welcome to Turned",
    textKonto: "Create your account. It stays on this computer.",
    titelPasswort: "Forgotten password",
    textPasswort: "Turned creates a new starter password. Your documents and learning progress stay.",
    name: "Username",
    namensregel: "3 to 30 characters, a to z, digits, dot and underscore",
    anlegen: "Create account",
    zuruecksetzen: "Reset password",
    startpasswort: "Starter password",
    textStartpasswort: "Copy the starter password, it appears only once. When you sign in, you choose your own.",
    kopieren: "Copy",
    kopiert: "Copied",
    kopierenMisslungen: `Copying did not work. Select the starter password and copy it yourself with ${MAC ? "Cmd" : "Ctrl"}+C.`,
    weiter: "Continue to sign-in",
    wiederherstellen: "Restore from backup",
    wiederherstellenText: "Turned first checks the whole backup. Then the backup replaces all accounts and data in this Turned. Turned does not delete what is here now, it moves it to a separate folder.",
    sicherungWaehlen: "Choose backup …",
    sicherungPasswort: "Password of the backup",
    zurueck: "Back",
  },
  fehlerTitel: "Turned does not start",
  startfehler: {
    neuereDaten: "Your data comes from a newer version of Turned. Install the latest version.",
    geheimnisse: "This file is missing or incomplete. Turned cannot open your database without it. Restore it from a copy:",
    datenbank: "The database does not start. The log in the data folder gives the reason.",
    sonst: "Something went wrong during the start. Your data is still there.",
  },
  abgestuerzt: "Turned stopped unexpectedly. Everything that was saved is still there.",
  nochmals: "Start again",
  protokoll: "Show log",
  laufzeitTitel: "A component from Microsoft is missing",
  laufzeit: "Turned needs the \"Visual C++ Redistributable\" (x64) from Microsoft. Download and install it, then start Turned again.",
  laufzeitHolen: "Download from Microsoft",
  sicherung: {
    ordnerWaehlen: "Folder for the backups",
    ordnerInDaten: "This folder belongs to the data of Turned. Choose another one, ideally on another drive.",
    endung: "Turned backup",
    stoppt: "Turned is stopping its server and database.",
    kopieren: "Turned is backing up your data: {prozent} %",
    pruefen: "Turned is reading the backup back to check it: {prozent} %",
    pruefenVorher: "Turned is checking the backup: {prozent} %",
    tauscht: "Turned is putting the data from the backup in place.",
    gesichert: "The backup is ready",
    gesichertText: "Turned has read it back and checked it. It cannot be opened without the password.",
    nichtGesichert: "There is no new backup",
    wiederhergestellt: "Your data is restored",
    wiederhergestelltText: "Sign in with the account from the backup. What was in Turned before is in this folder. Delete it when you no longer need it:",
    nichtWiederhergestellt: "The backup was not restored",
    angaben: "Backup from {datum}, Turned {version}",
    abbrechen: "Cancel",
    zeigen: "Show in folder",
    ok: "OK",
  },
  sicherungsgrund: {
    passwort: "The password does not match this backup. If you are sure it is right, the beginning of the file is damaged.",
    beschaedigt: "The backup is damaged or incomplete.",
    keineSicherung: "This file is not a backup from Turned.",
    anderesSystem: "This backup comes from another system, for example from Windows instead of a Mac or from a Mac with a different chip. It cannot be restored here. Nothing has changed.",
    neuereFassung: "This backup comes from a newer version of Turned. Install the latest version first. Nothing has changed.",
    aelteresPostgres: "This backup comes from an older version with a different database. Install the version it names first. Nothing has changed.",
    platz: "There is not enough free space. A USB stick formatted as FAT32 also cannot hold a file larger than 4 GB.",
    ordner: "Turned cannot write to the chosen folder. Is the drive plugged in?",
    datenbank: "The database from the backup does not start on this computer. Nothing has changed.",
    abgebrochen: "You cancelled.",
    fehler: "That did not work. The file \"sicherung.log\" in the data folder under \"protokoll\" gives the reason.",
  },
};

export const texteFuer = (sprache: string): Texte => (sprache.toLowerCase().startsWith("de") ? de : en);
