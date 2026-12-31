import type { Fremdleser } from "./webseite";

// Ticket 724: Jina Reader öffnet eine Adresse in seinem Browser und gibt die Seite zurück (jina.ai/reader, gelesen am
// 30.12.2026). Turned fragt ihn nur mit dem Schlüssel der Person. An Jina geht nur die Adresse, nie Material der Person.

export const JINA_URL = "https://r.jina.ai/";
/** Wartezeit auf Jina, der die Seite erst im Browser lädt. Startwert ohne Evidenz. */
const ZEITLIMIT_MS = 30_000;

async function abrufen(schluessel: string, adresse: string, holen: typeof fetch): Promise<Response> {
  return holen(JINA_URL, {
    method: "POST",
    // "html": Die Seite kommt als HTML, so liest Turned sie wie jede andere und erkennt eine gemeldete Bezahlschranke.
    headers: { authorization: `Bearer ${schluessel}`, "x-return-format": "html" },
    body: new URLSearchParams({ url: adresse }),
    signal: AbortSignal.timeout(ZEITLIMIT_MS),
  });
}

/** Liest Seiten über Jina Reader mit diesem Schlüssel. null: Jina hat die Seite nicht geliefert. */
export function jinaLeser(schluessel: string, holen: typeof fetch = globalThis.fetch): Fremdleser {
  return async (adresse) => {
    try {
      const antwort = await abrufen(schluessel, adresse, holen);
      return antwort.ok ? await antwort.text() : null;
    } catch {
      return null;
    }
  };
}

/** Prüft den Schlüssel beim Speichern mit dem Abruf einer fremden Beispielseite. Wirft, wenn Jina ihn ablehnt. */
export async function jinaPruefen(schluessel: string, holen: typeof fetch = globalThis.fetch): Promise<void> {
  const antwort = await abrufen(schluessel, "https://example.com/", holen);
  if (antwort.ok) return;
  const meldung = await antwort.json().then((j: { message?: unknown }) => (typeof j.message === "string" ? j.message : null)).catch(() => null);
  throw new Error(meldung ?? `HTTP ${String(antwort.status)}`);
}
