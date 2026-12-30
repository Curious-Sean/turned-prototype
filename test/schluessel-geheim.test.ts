import { afterEach, expect, test, vi } from "vitest";
import { cohereErstellen } from "../src/server/bedeutung";
import { bindung, DIENST_ZWECK } from "../src/server/dienstschluessel";
import { schluesselAbleiten, verschluesseln } from "../src/server/verschluesselung";
import { idAus, personAnmelden, SCHLUESSEL_GEHEIMNIS, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 261: Kein Fehler eines Dienstes gibt den Schlüssel preis. Alle Dienste antworten hier nur als Attrappe.

let u: Umgebung;
afterEach(async () => {
  vi.restoreAllMocks();
  await u.schliessen();
});

function umschreiben(cookie: string): Promise<Response> {
  const formular = new FormData();
  formular.set("ton", new File([new Uint8Array([1, 2, 3])], "aufnahme.wav", { type: "audio/wav" }));
  return u.anfrage("/api/umschrift", { cookie, body: formular });
}

// Manche Dienste wiederholen den Schlüssel in ihrer Fehlermeldung, auch an einer Stelle, an der turned den Text kürzt.
const GEHEIM = "geheim-von-mia-abcdefgh";
/** Der Schlüssel beginnt vor Zeichen 300 und endet danach. */
const wiederholt = () => Promise.resolve(new Response(`${"x".repeat(285)}${GEHEIM}`, { status: 401 }));

test("Mikrofon: Person und Protokoll sehen den Schlüssel auch später nicht", async () => {
  u = await umgebungErstellen([], undefined, { deepgram: wiederholt, ohneSchluessel: true });
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

  const mia = await personAnmelden(u, "mia");
  // Das Eintragen prüft den Schlüssel, die Attrappe lehnt ihn ab. So steht er schon in der Datenbank.
  const geheim = verschluesseln(schluesselAbleiten(SCHLUESSEL_GEHEIMNIS, DIENST_ZWECK), bindung(idAus(mia), "deepgram"), GEHEIM);
  await u.alsVerwaltung(`INSERT INTO dienstschluessel (person_id, dienst, schluessel) VALUES ('${idAus(mia)}', 'deepgram', '${geheim}')`);

  const antwort = await umschreiben(mia);

  expect(antwort.status).toBe(502);
  expect(await antwort.text()).not.toContain("geheim");
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("geheim");
});

test("Cohere: der Fehler eines Aufrufs nennt den Schlüssel nicht", async () => {
  u = await umgebungErstellen();
  const fehler = String(
    await cohereErstellen({ schluessel: () => Promise.resolve(GEHEIM), fetch: wiederholt }).einbetten(["Herz"], "anfrage", { personId: "p", sessionId: null }).then(() => "kein Fehler", (f: unknown) => f),
  );
  expect(fehler).toContain("401");
  expect(fehler).not.toContain("geheim");
});
