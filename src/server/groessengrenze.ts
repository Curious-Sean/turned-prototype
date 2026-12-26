import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Fehler } from "../shared/schemas";

// Ticket 524: Ohne Grenze lädt der Server jede Anfrage ganz in den Arbeitsspeicher, bevor er sie prüft.

/** Eine Notiz mit 10'000 Absätzen zu 200 Zeichen ist als JSON rund 4 MB gross. */
export const GROESSTE_ANFRAGE_BYTES = 16 * 1024 * 1024;
/** Benutzername und Passwort. Diesen Weg erreicht man ohne Anmeldung. */
export const GROESSTE_ANMELDUNG_BYTES = 10 * 1024;

/**
 * Wege für Dateien, jeder mit eigener Grenze bei seiner Route. Fehlt ein neuer Weg hier, gilt für ihn die Grenze für alle:
 * Zu grosse Dateien lehnt er dann ab, ungeschützt ist er nie.
 */
const UPLOADS = [
  /^POST \/api\/themen\/[^/]+\/dokumente$/,
  /^POST \/api\/dokumente$/,
  /^POST \/api\/notizen\/[^/]+\/bilder$/,
  /^POST \/api\/skizzen$/,
  /^PUT \/api\/skizzen\/[^/]+$/,
  /^POST \/api\/umschrift$/,
  /^POST \/api\/meldungen$/,
];

const grenze = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json<Fehler>({ code: "anfrage_zu_gross" }, 413) });
const fuerAlle = grenze(GROESSTE_ANFRAGE_BYTES);
const fuerAnmeldung = grenze(GROESSTE_ANMELDUNG_BYTES);

/** Lehnt zu grosse Anfragen mit 413 ab, bevor sie ganz im Arbeitsspeicher liegen. */
export const mitGroessengrenze: MiddlewareHandler = (c, next) => {
  if (c.req.path.startsWith("/api/auth/")) return fuerAnmeldung(c, next);
  return UPLOADS.some((weg) => weg.test(`${c.req.method} ${c.req.path}`)) ? next() : fuerAlle(c, next);
};
