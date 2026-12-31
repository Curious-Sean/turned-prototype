// Ticket 585: was das Fenster (desktop/fenster/haupt.ts) und der Dienst (dienst.ts) einander schicken.

export type AnDienst =
  | { art: "beenden" }
  /** Turned möchte ans Lernen erinnern und fragt, ob gerade jemand lernt (Ticket 611). */
  | { art: "lernstand" }
  /** Ticket 723: die Seite aus dem Fenster, das PDF in Base64. null: nicht geladen. */
  | { art: "seite"; nr: number; gelesen: { html: string; pdf: string } | null };

export type Schritt = "datenbank" | "sicherung" | "server";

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
  /** Turned antwortet unter `adresse`, aber nur auf Anfragen mit `merkmal` (Ticket 696, src/server/zugang.ts). */
  | { art: "bereit"; adresse: string; merkmal: string }
  /** Der Stand in lernstand.json ist neu. */
  | { art: "lernstand"; sessionOffen: boolean }
  /** Ticket 723: Turned kann die Seite ohne Fenster nicht lesen. */
  | { art: "seite"; nr: number; adresse: string }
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
