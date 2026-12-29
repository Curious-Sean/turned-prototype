import type { MeldungEntwicklung } from "../shared/schemas";

// Ticket 663, entschieden am 29.12.2026 vom Gründer: Eine Meldung geht auf Klick auch an die Entwicklung von Turned. Das
// Skript src/schaufenster/landingpage/meldung.php auf turned.ch schickt sie als E-Mail weiter.

const ADRESSE = "https://turned.ch/meldung.php";
const ZEITLIMIT_MS = 15_000;

/** Ob turned.ch die Meldung angenommen hat. */
export async function entwicklungMelden(meldung: MeldungEntwicklung): Promise<boolean> {
  try {
    const antwort = await fetch(ADRESSE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(meldung),
      redirect: "error",
      signal: AbortSignal.timeout(ZEITLIMIT_MS),
    });
    // Eine Seite des Hostings antwortet mit 200, das Skript nur mit 204.
    return antwort.status === 204;
  } catch {
    return false;
  }
}
