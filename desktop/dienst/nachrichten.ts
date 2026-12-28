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
  /** Turned antwortet unter `adresse`. `kontoFehlt`: Es gibt noch kein Konto, die Person legt das erste an. */
  | { art: "bereit"; adresse: string; kontoFehlt: boolean }
  | { art: "startpasswort"; benutzername: string; startpasswort: string }
  | { art: "abgelehnt"; grund: Ablehnung }
  /** Der Stand in lernstand.json ist neu. */
  | { art: "lernstand"; sessionOffen: boolean }
  /** Der Start ist gescheitert, der Dienst endet. `einzelheit`: ein Pfad oder die Meldung des Programms. */
  | { art: "fehler"; grund: Startfehlergrund; einzelheit: string };
