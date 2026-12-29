import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { KeinDeepgramSchluessel, type Umschreiber } from "./deepgram";
import { OhneGeheimnis } from "./eigener-schluessel";
import { KeinAudio, KostenlimitErreicht } from "./gateway";
import type { Angemeldet } from "./http";
import { fehlerMelden } from "./fehlergrund";
import type { Fehler, Umschrift } from "../shared/schemas";

// Ticket 79: Mikrofon im Eingabefeld. Die Person spricht, der gewählte Weg schreibt das Gesprochene um (Ticket
// 662), der Text landet im Eingabefeld, und die Person schickt ihn selbst ab. Die Route kennt keine Ablage: Die
// Aufnahme lebt nur im Speicher dieser Anfrage und ist mit ihr verworfen. In den Verlauf der Session kommt nur, was die
// Person abschickt.

/**
 * Höchstens so gross darf eine Aufnahme sein. Die Oberfläche schickt WAV mit 16 kHz, Mono, 16 Bit, also 32 kB pro Sekunde,
 * und beendet eine Aufnahme nach 5 Minuten: knapp 10 MB.
 */
const GROESSTE_AUFNAHME_BYTES = 12 * 1024 * 1024;

export function umschriftRouten({ umschreiber }: { umschreiber: Umschreiber }) {
  const routen = new Hono<Angemeldet>();
  const groesse = bodyLimit({ maxSize: GROESSTE_AUFNAHME_BYTES, onError: (c) => c.json<Fehler>({ code: "datei_zu_gross" }, 413) });

  // Eine Aufnahme als multipart/form-data, Feld `ton`. Antwort: der Text. Die Aufnahme wird nirgends gespeichert.
  routen.post("/umschrift", groesse, async (c) => {
    const formular = await c.req.parseBody().catch(() => null);
    const ton = formular?.ton;
    if (!(ton instanceof File) || ton.size === 0 || !ton.type.startsWith("audio/")) {
      return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    }
    try {
      const text = await umschreiber.umschreiben({ daten: new Uint8Array(await ton.arrayBuffer()), mediaType: ton.type }, c.var.personId);
      return c.json<Umschrift>({ text });
    } catch (fehler) {
      if (fehler instanceof KostenlimitErreicht) return c.json<Fehler>({ code: "kostenlimit_erreicht" }, 429);
      if (fehler instanceof KeinAudio) return c.json<Fehler>({ code: "kein_audio" }, 422);
      // Ohne Schlüssel nimmt der Server keinen anderen Anbieter, das Mikrofon zeigt den Fehler.
      if (fehler instanceof KeinDeepgramSchluessel) return c.json<Fehler>({ code: "kein_schluessel" }, 503);
      // Ein gespeicherter Schlüssel der Person ist nicht lesbar: kein stiller Rückfall auf den Schlüssel von turned.
      if (fehler instanceof OhneGeheimnis) {
        console.error("Eigener Deepgram-Schlüssel nicht lesbar:", fehler.message);
        return c.json<Fehler>({
          code: "umschrift_fehler",
          meldung: "Dein Deepgram-Schlüssel ist auf dem Server nicht lesbar. Lösch ihn in den Einstellungen und gib ihn neu ein.",
        }, 502);
      }
      // Ticket 662: Deepgram, das angebundene Modell oder dieser Computer. Der Grund nennt, wer es war.
      const grund = fehlerMelden("Die Aufnahme liess sich nicht umschreiben", fehler);
      return c.json<Fehler>({ code: "umschrift_fehler", meldung: grund.wortlaut, grund }, 502);
    }
  });

  return routen;
}
