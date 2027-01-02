import { APICallError, isStepCount, Output, streamText, tool, type LanguageModel } from "ai";
import { z } from "zod";
import type { ChatGptErgebnis, ChatGptPunkt } from "../../shared/schemas";
import { AnbieterFehler, grundAus } from "../fehlergrund";
import type { Modellkatalog } from "./katalog";

// Selbsttest für Modelle, die in keinem Katalog stehen: im ChatGPT-Abo (Ticket 584) und hinter einer eigenen Adresse
// (Ticket 634). Vier kurze Aufrufe mit festem Inhalt, ohne Daten der Person.

/** Was der Selbsttest über ein Modell ergab. */
export type Faehigkeiten = Partial<Record<ChatGptPunkt, ChatGptErgebnis["geht"]>>;

/** Der Teil des Modellkatalogs, den das Gateway über ein Modell braucht. */
export type Gatewaykatalog = Pick<Modellkatalog, "preis" | "strukturiert" | "werkzeuge" | "grenzen" | "ton" | "bilder" | "tiefsteDenkstufe">;

/** Ein rotes Quadrat, 64 mal 64 Pixel. */
const ROTES_BILD = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsItw/dMZxQi+hcEKLNO+FgEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQGBywLQTQDx3uY1cQAAAABJRU5ErkJggg==";

/** Der Aufruf kam durch, aber die Antwort passt nicht. Das zählt als "nein". */
class Unpassend extends Error {}

type Probe = (model: LanguageModel) => Promise<void>;

async function lauf(ergebnis: { stream: AsyncIterable<{ type: string; error?: unknown }> }): Promise<void> {
  for await (const teil of ergebnis.stream) {
    if (teil.type === "error") throw teil.error;
  }
}

const PROBEN: Record<ChatGptPunkt, Probe> = {
  text: async (model) => {
    const e = streamText({ model, prompt: "Antworte nur mit OK.", maxRetries: 0, onError: () => undefined });
    await lauf(e);
    if ((await e.text).trim() === "") throw new Unpassend("Die Antwort war leer.");
  },
  form: async (model) => {
    const schema = z.object({ tage: z.number() });
    const e = streamText({ model, prompt: "Wie viele Tage hat eine Woche?", output: Output.object({ schema }), maxRetries: 0, onError: () => undefined });
    await lauf(e);
    const text = await e.text;
    try {
      schema.parse(JSON.parse(text));
    } catch {
      throw new Unpassend(`Die Antwort hält die Form nicht ein: ${text.slice(0, 200)}`);
    }
  },
  werkzeuge: async (model) => {
    const gerufen: string[] = [];
    const raumnummer = tool({
      description: "Nennt die Raumnummer einer Vorlesung.",
      inputSchema: z.object({ vorlesung: z.string() }),
      execute: ({ vorlesung }) => {
        gerufen.push(vorlesung);
        return Promise.resolve("Raum 204");
      },
    });
    const e = streamText({
      model,
      prompt: "In welchem Raum ist die Vorlesung Anatomie? Schlag mit dem Werkzeug nach und antworte mit der Raumnummer.",
      tools: { raumnummer },
      stopWhen: isStepCount(3),
      maxRetries: 0,
      onError: () => undefined,
    });
    await lauf(e);
    if (gerufen.length === 0) throw new Unpassend("Das Modell rief das Werkzeug nicht auf.");
    if ((await e.text).trim() === "") throw new Unpassend("Nach dem Werkzeug kam keine Antwort.");
  },
  bild: async (model) => {
    const e = streamText({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Welche Farbe hat das Quadrat? Antworte auf Deutsch mit einem Wort." },
            { type: "file", data: ROTES_BILD, mediaType: "image/png" },
          ],
        },
      ],
      maxRetries: 0,
      onError: () => undefined,
    });
    await lauf(e);
    const text = await e.text;
    if (!/rot|red/i.test(text)) throw new Unpassend(`Das Modell erkennt das Testbild nicht: ${text.slice(0, 200)}`);
  },
};

/** Lehnt der Anbieter genau diese Anfrage ab? Nutzungsgrenze, Störung oder fehlendes Netz sagen nichts über die Fähigkeit. */
function abgelehnt(fehler: unknown): boolean {
  return fehler instanceof Unpassend || (APICallError.isInstance(fehler) && [400, 403, 404, 422].includes(fehler.statusCode ?? 0));
}

/**
 * Prüft `model` und nennt es in den Ergebnissen `modell`. Geht schon Text nicht, bleiben die übrigen Punkte ungeprüft.
 */
export async function modellPruefen(model: LanguageModel, modell: string): Promise<ChatGptErgebnis[]> {
  const pruefen = async (punkt: ChatGptPunkt): Promise<ChatGptErgebnis> => {
    try {
      await PROBEN[punkt](model);
      return { modell, punkt, geht: "ja", meldung: null };
    } catch (fehler) {
      const { wortlaut, status } = grundAus(fehler);
      // Eine abgelaufene Anmeldung ist kein HTTP-Fehler dieser Anfrage, `AnbieterFehler` trägt dann keinen Status.
      const meldung = status === undefined || fehler instanceof AnbieterFehler ? wortlaut : `HTTP ${String(status)}: ${wortlaut}`;
      return { modell, punkt, geht: abgelehnt(fehler) ? "nein" : "unklar", meldung };
    }
  };
  const text = await pruefen("text");
  const uebrige: ChatGptPunkt[] = ["form", "werkzeuge", "bild"];
  if (text.geht !== "ja") return [text, ...uebrige.map((punkt) => ({ modell, punkt, geht: "unklar" as const, meldung: text.meldung }))];
  const ergebnisse = [text];
  for (const punkt of uebrige) ergebnisse.push(await pruefen(punkt));
  return ergebnisse;
}
