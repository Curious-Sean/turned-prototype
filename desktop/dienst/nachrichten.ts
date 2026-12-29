// Ticket 585: was das Fenster (desktop/fenster/haupt.ts) und der Dienst (dienst.ts) einander schicken.

export type AnDienst =
  | { art: "konto" | "passwort"; benutzername: string }
  | { art: "beenden" }
  /** Turned möchte ans Lernen erinnern und fragt, ob gerade jemand lernt (Ticket 611). */
  | { art: "lernstand" };

export type Schritt = "datenbank" | "sicherung" | "server";
export type Ablehnung = "ungueltig" | "vergeben" | "unbekannt" | "fehler";

/** `neuereDaten`: Eine neuere Fassung hat die Daten angelegt. `geheimnisse`: turned.env fehlt, die Datenbank aber nicht. */
export type Startfehlergrund = "neuereDaten" | "geheimnisse" | "datenbank" | "sonst";

export class Startfehler extends Error {
  readonly grund: Startfehlergrund;
  constructor(grund: Startfehlergrund, einzelheit: string, ursache?: unknown) {
    super(einzelheit, { cause: ursache });
    this.grund = grund;
  }
}

export type VomDienst =
  | { art: "schritt"; schritt: Schritt }
  /** Turned antwortet unter `adresse`. `kontoFehlt`: Es gibt noch kein Konto, die Person legt das erste an.
   *  `startpasswortGilt`: Bei jedem Konto gilt noch das Startpasswort (Ticket 678). */
  | { art: "bereit"; adresse: string; kontoFehlt: boolean; startpasswortGilt: boolean }
  | { art: "startpasswort"; benutzername: string; startpasswort: string }
  | { art: "abgelehnt"; grund: Ablehnung }
  /** Der Stand in lernstand.json ist neu. */
  | { art: "lernstand"; sessionOffen: boolean }
  /** Der Start ist gescheitert, der Dienst endet. `einzelheit`: ein Pfad oder die Meldung des Programms. */
  | { art: "fehler"; grund: Startfehlergrund; einzelheit: string };

// Ticket 660: was das Fenster und der Prozess für die Sicherung (sicherung-prozess.ts) einander schicken. Das Passwort geht
// nur über diese Verbindung, nie als Argument oder in der Umgebung, dort läsen es andere Programme.

export type AnSicherung =
  | { art: "sichern"; ziel: string; passwort: string; turned: string }
  | { art: "wiederherstellen"; quelle: string; passwort: string }
  /** Server und Datenbank stehen, die geprüften Daten dürfen an ihren Platz. */
  | { art: "tauschen" }
  | { art: "abbrechen" };

export type Sicherungsschritt = "kopieren" | "pruefen";

/** `passwort`: falsch, oder schon der Anfang der Datei ist beschädigt. `datenbank`: Die gesicherte startet hier nicht. */
export type Sicherungsgrund = "passwort" | "beschaedigt" | "keineSicherung" | "anderesSystem" | "neuereFassung" | "aelteresPostgres" | "platz" | "ordner" | "datenbank" | "abgebrochen" | "fehler";

export type Sicherungsergebnis =
  | { art: "gesichert"; erstellt: string }
  /** `alt`: der Ordner mit den bisherigen Daten. */
  | { art: "wiederhergestellt"; alt: string }
  | { art: "gescheitert"; grund: Sicherungsgrund };

export type VonSicherung =
  | { art: "fortschritt"; schritt: Sicherungsschritt; anteil: number }
  /** Die Sicherung ist entschlüsselt und geprüft, noch ist nichts geändert. */
  | { art: "geprueft" }
  | Sicherungsergebnis;
