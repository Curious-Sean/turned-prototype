import { afterEach, describe, expect, test } from "vitest";
import {
  gespraechSchema,
  lernzielListeSchema,
  sessionSchema,
  type Gespraech,
  type Materialtreue,
} from "../src/shared/schemas";
import type { Aufnahme } from "../scripts/aufnahme";
import type { Einordnung } from "../src/server/entscheider";
import { pdfBauen } from "./pdf";
import {
  alleEreignisse,
  ANTWORT_MIT_BEGRUENDUNG,
  hochladen,
  personAnmelden,
  themaAnlegen,
  umgebungErstellen,
  type Umgebung,
} from "./umgebung";

// Ticket 22: Die drei Stufen der Materialtreue wirken auf Turny (03-lernablauf.md, "Materialtreue"). Bei "strikt"
// bringt Turny Modellwissen nur auf ausdrückliche Nachfrage der Person ein. Kennzeichnet er eine Aussage trotzdem mit
// [Modellwissen], fordert der Code die Antwort einmal neu an, wie bei einer Frage, die die Prüfung nicht besteht.

const PDF = pdfBauen([
  { zeilen: ["Adenoide", "Die Rachenmandel bildet sich", "ab dem Schulalter zurück."] },
  { zeilen: ["Ohr", "Ohrmuschel und Gehörgang"] },
]);

const MODELLWISSEN = "Lymphatisches Gewebe wächst schneller als der Schädel. [Modellwissen]";

/** Turnys Antwort aus S3, der zweite Fakt ist hier Modellwissen mit seiner Marke. */
const MIT_MODELLWISSEN: Aufnahme = {
  datei: "schritt-falsche-fundstelle.sse",
  ersetzen: { von: "Knopfbatterien in der Nase verursachen eine Kolliquationsnekrose. [D1 S. 14]", durch: MODELLWISSEN },
};

describe("Materialtreue im Gespräch", () => {
  let u: Umgebung | null = null;
  afterEach(async () => {
    await u?.schliessen();
    u = null;
  });

  /**
   * Lena startet mit dem PDF eine Session mit dieser Materialtreue und gibt ihre Einschätzung ab. Zwei Lernziele, wie
   * sie die Aufnahme des Plans braucht.
   */
  async function einschaetzungAbgeben(umgebung: Umgebung, materialtreue: Materialtreue, text = "Kaum etwas."): Promise<Gespraech> {
    const cookie = await personAnmelden(umgebung, "lena");
    const themaId = await themaAnlegen(umgebung, cookie, "Pädiatrie");
    const hochgeladen = await hochladen(umgebung, cookie, themaId, { name: "orl11.pdf", daten: PDF });
    const { id: dokumentId } = (await hochgeladen.json()) as { id: string };
    const lernziele = lernzielListeSchema.parse(
      await (
        await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
          cookie,
          body: {
            lernziele: [
              { wortlaut: "die Adenoide beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
              { wortlaut: "erklären, wann die Rachenmandel stört", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
            ],
          },
        })
      ).json(),
    );
    const gestartet = await umgebung.anfrage("/api/sessions", {
      cookie,
      body: { themaId, dokumentIds: [dokumentId], lernzielIds: lernziele.map((l) => l.id), materialtreue },
    });
    const { id } = sessionSchema.parse(await gestartet.json());
    await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });

    const ereignisse = await alleEreignisse(
      await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text, sicherheit: 30 } }),
    );
    expect(ereignisse.at(-1)).toMatchObject({ art: "fertig" });
    return gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
  }

  test("bei strikt fordert der Code eine Antwort mit Modellwissen einmal neu an und nennt Turny die Aussage", async () => {
    u = await umgebungErstellen(["plan.sse", MIT_MODELLWISSEN, "schritt-probe-1.sse"]);

    const gespraech = await einschaetzungAbgeben(u, "strikt");

    expect(u.api.anfragen).toHaveLength(3);
    const neu = JSON.stringify(u.api.anfragen[2]);
    expect(neu).toContain("Prüfung:");
    expect(neu).toContain("Lymphatisches Gewebe wächst schneller als der Schädel.");
    expect(gespraech.nachrichten.at(-1)?.text).not.toContain("[Modellwissen]");
  });

  test("bei normal und flexibel bleibt Modellwissen mit seiner Marke stehen, ohne neuen Anlauf", async () => {
    for (const materialtreue of ["normal", "flexibel"] as const) {
      u = await umgebungErstellen(["plan.sse", MIT_MODELLWISSEN]);

      const gespraech = await einschaetzungAbgeben(u, materialtreue);

      expect(u.api.anfragen).toHaveLength(2);
      expect(gespraech.nachrichten.at(-1)?.text).toContain(MODELLWISSEN);
      await u.schliessen();
      u = null;
    }
  });

  // Eval S15: Die Person stösst ein Seitenthema an. Die Eingabe beantwortet die offene Frage nicht, Turny antwortet
  // neben der Frage (Ticket 19). Auch dort gilt die Materialtreue. Ticket 121: Eine Nebenfrage öffnet seither ihr eigenes
  // Feld, neben der Frage antwortet Turny etwa auf "Sonstiges".
  test("bei strikt gilt dasselbe für eine Antwort neben der offenen Frage", async () => {
    const neben: Einordnung = { ...ANTWORT_MIT_BEGRUENDUNG, weiterleitung: "sonstiges", eigenerVersuch: false, lernhandlung: "kein_lernanliegen", art: "rest" };
    u = await umgebungErstellen(["plan.sse", MIT_MODELLWISSEN, "schritt-nebenfrage.sse"], undefined, { entscheider: neben });

    const gespraech = await einschaetzungAbgeben(u, "strikt", "Warum wächst die Rachenmandel so schnell?");

    expect(u.api.anfragen).toHaveLength(3);
    const neu = JSON.stringify(u.api.anfragen[2]);
    expect(neu).toContain("Vorgabe: Eingabe neben der Frage: etwas anderes als eine Frage zum Stoff.");
    expect(neu).toContain("Prüfung:");
    expect(neu).toContain("Lymphatisches Gewebe wächst schneller als der Schädel.");
    expect(gespraech.nachrichten.at(-1)?.text).not.toContain("[Modellwissen]");
  });
});
