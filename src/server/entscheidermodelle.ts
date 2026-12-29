import { Hono } from "hono";
import { z } from "zod";
import type { Entscheidermodell, Entscheidermodelle, Fehler } from "../shared/schemas";
import type { Angemeldet } from "./http";

// Ticket 683: die Entscheidungsmodelle, die OpenRouter anbietet, für die Wahl in den Einstellungen. Die Liste ist
// öffentlich und braucht keinen Schlüssel. Der Server holt sie, damit der Browser der Person nicht selbst bei OpenRouter
// anfragt. Quelle: openrouter.ai/docs/guides/features/decisions, "Discovering Decisions models", gelesen am 29.12.2026.

const LISTE_URL = "https://openrouter.ai/api/v1/models?output_modalities=decisions";
const ZEITGRENZE_MS = 10_000;
const GILT_MS = 60 * 60 * 1000;

const listeSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      pricing: z.object({ prompt: z.coerce.number(), completion: z.coerce.number() }),
      architecture: z.object({ input_modalities: z.array(z.string()) }),
    }),
  ),
});

/** Gratismodelle zuerst, danach nach Preis, bei gleichem Preis nach Name. Kennungen mit "~" zeigen nur auf ein anderes Modell der Liste. */
export function modelleOrdnen(roh: unknown): Entscheidermodell[] {
  return listeSchema
    .parse(roh)
    .data.filter((m) => !m.id.startsWith("~"))
    .map((m) => ({
      id: m.id,
      name: m.name,
      eingabeDollar: m.pricing.prompt * 1_000_000,
      gratis: m.pricing.prompt === 0 && m.pricing.completion === 0,
      bilder: m.architecture.input_modalities.includes("image"),
    }))
    .sort((a, b) => Number(b.gratis) - Number(a.gratis) || a.eingabeDollar - b.eingabeDollar || a.name.localeCompare(b.name));
}

/** GET /api/entscheidermodelle. Eine geholte Liste gilt eine Stunde. */
export function entscheidermodelleRouten({ fetch = globalThis.fetch, jetzt = () => Date.now() }: { fetch?: typeof globalThis.fetch; jetzt?: () => number } = {}) {
  let gemerkt: { bis: number; modelle: Entscheidermodell[] } | null = null;
  return new Hono<Angemeldet>().get("/entscheidermodelle", async (c) => {
    if (gemerkt === null || gemerkt.bis <= jetzt()) {
      try {
        const antwort = await fetch(LISTE_URL, { signal: AbortSignal.timeout(ZEITGRENZE_MS) });
        if (!antwort.ok) throw new Error(`HTTP ${String(antwort.status)}`);
        gemerkt = { bis: jetzt() + GILT_MS, modelle: modelleOrdnen(await antwort.json()) };
      } catch (fehler) {
        console.warn(`Liste der Entscheidungsmodelle von OpenRouter nicht geholt: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
        return c.json<Fehler>({ code: "unerwartet" }, 503);
      }
    }
    return c.json<Entscheidermodelle>({ modelle: gemerkt.modelle });
  });
}
