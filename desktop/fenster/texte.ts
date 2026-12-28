// Texte der Desktop-App ausserhalb von Turned: Startfenster, Menü, Meldungen (Ticket 585, 613). Die Sprache richtet sich
// nach dem System, denn vor dem Anmelden kennt die App die Sprache der Person nicht.
import type { Ablehnung, Schritt, Startfehlergrund } from "../dienst/nachrichten";

const MAC = process.platform === "darwin";

/** Einträge, die nur das Menü auf dem Mac hat. */
type MenueMac = "ueber" | "ausblenden" | "andereAusblenden" | "alleEinblenden" | "turnedBeenden" | "schliessen" | "fenster" | "minimieren" | "zoomen" | "alleNachVorn";

interface Texte {
  schritt: Record<Schritt, string>;
  ablehnung: Record<Ablehnung, string>;
  menue: Record<"datei" | "bearbeiten" | "ansicht" | "hilfe" | "passwort" | "daten" | "lizenzen" | "version" | "beenden" | "rueckgaengig" | "wiederholen" | "ausschneiden" | "kopieren" | "einfuegen" | "alles" | "neuLaden" | "groesser" | "kleiner" | "normal" | "vollbild" | MenueMac, string>;
  seite: Record<"titelKonto" | "textKonto" | "titelPasswort" | "textPasswort" | "name" | "namensregel" | "anlegen" | "zuruecksetzen" | "startpasswort" | "textStartpasswort" | "kopieren" | "kopiert" | "kopierenMisslungen" | "weiter", string>;
  fehlerTitel: string;
  startfehler: Record<Startfehlergrund, string>;
  abgestuerzt: string;
  nochmals: string;
  protokoll: string;
  laufzeitTitel: string;
  laufzeit: string;
  laufzeitHolen: string;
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
    passwort: "Passwort vergessen …", daten: "Datenordner öffnen", lizenzen: "Lizenzen", version: "Version {version}", beenden: "Beenden",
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
    passwort: "Forgotten password …", daten: "Open data folder", lizenzen: "Licences", version: "Version {version}", beenden: "Quit",
    rueckgaengig: "Undo", wiederholen: "Redo", ausschneiden: "Cut", kopieren: "Copy", einfuegen: "Paste", alles: "Select all",
    neuLaden: "Reload", groesser: "Zoom in", kleiner: "Zoom out", normal: "Actual size", vollbild: "Full screen",
    ueber: "About Turned", ausblenden: "Hide Turned", andereAusblenden: "Hide others", alleEinblenden: "Show all", turnedBeenden: "Quit Turned",
    schliessen: "Close window", fenster: "Window", minimieren: "Minimize", zoomen: "Zoom", alleNachVorn: "Bring all to front",
  },
  seite: {
    titelKonto: "Welcome to Turned",
    textKonto: "Create your account. It stays on this computer.",
    titelPasswort: "Forgotten password",
    textPasswort: "Turned creates a new start password. Your documents and learning progress stay.",
    name: "Username",
    namensregel: "3 to 30 characters, a to z, digits, dot and underscore",
    anlegen: "Create account",
    zuruecksetzen: "Reset password",
    startpasswort: "Start password",
    textStartpasswort: "Copy the start password, it appears only once. When you sign in, you choose your own.",
    kopieren: "Copy",
    kopiert: "Copied",
    kopierenMisslungen: `Copying did not work. Select the start password and copy it yourself with ${MAC ? "Cmd" : "Ctrl"}+C.`,
    weiter: "Continue to sign-in",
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
};

export const texteFuer = (sprache: string): Texte => (sprache.toLowerCase().startsWith("de") ? de : en);
