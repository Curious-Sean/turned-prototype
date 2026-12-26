import { describe, expect, test } from "vitest";
import { jevErstellen } from "../src/server/jev";

const WER = { personId: "p", sessionId: "s" };

// Jev von TypeSafe, Ticket 20. Siehe 01-architektur.md, "Was über Jev bekannt ist". Die API ist durch ein `fetch`
// ersetzt, das die Anfrage festhält und eine Antwort in der Form aus Ticket 01 gibt.

function jevAttrappe(antwort: unknown, status = 200) {
  const anfragen: { url: string; init: RequestInit }[] = [];
  const fetch = (url: string | URL | Request, init?: RequestInit) => {
    anfragen.push({ url: url as string, init: init ?? {} });
    return Promise.resolve(new Response(JSON.stringify(antwort), { status }));
  };
  return { anfragen, fetch };
}

describe("Jev", () => {
  test("fragt jev-latest mit dem Schlüssel von turned und liefert Wahl, Wahrscheinlichkeit und Konfidenz", async () => {
    const api = jevAttrappe({
      answers: { ergebnis: { choice: "richtig", probabilities: { richtig: 0.85, teilweise: 0.15, falsch: 0 }, confidence: 0.77 } },
      usage: { input_tokens: 436 },
    });
    const jev = jevErstellen({ schluessel: "ts-geheim", fetch: api.fetch });

    const wahlen = await jev.waehlen("Frage und Antwort", {
      ergebnis: { anweisung: "Wie gut ist die Antwort?", optionen: { richtig: "ganz", teilweise: "halb", falsch: "nicht" } },
    }, WER);

    expect(wahlen).toEqual({ ergebnis: { wahl: "richtig", wahrscheinlichkeit: 0.85, konfidenz: 0.77 } });
    expect(api.anfragen).toHaveLength(1);
    const [anfrage] = api.anfragen;
    expect(anfrage?.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(anfrage?.init.method).toBe("POST");
    expect(new Headers(anfrage?.init.headers).get("authorization")).toBe("Bearer ts-geheim");
    expect(JSON.parse(anfrage?.init.body as string)).toEqual({
      state: "Frage und Antwort",
      model: "jev-latest",
      questions: {
        ergebnis: {
          type: "choice",
          instructions: "Wie gut ist die Antwort?",
          criteria: { richtig: "ganz", teilweise: "halb", falsch: "nicht" },
        },
      },
    });
  });

  test("eine Antwort ausser HTTP 200 wirft, mit dem Status in der Meldung", async () => {
    const jev = jevErstellen({ schluessel: "ts", fetch: jevAttrappe({ error: "invalid key" }, 401).fetch });

    await expect(jev.waehlen("x", { a: { anweisung: "?", optionen: { ja: "j", nein: "n" } } }, WER)).rejects.toThrow(/401/);
  });

  test("eine Wahl ausserhalb der Optionen wirft", async () => {
    const api = jevAttrappe({ answers: { a: { choice: "vielleicht", probabilities: { vielleicht: 1 }, confidence: 1 } } });
    const jev = jevErstellen({ schluessel: "ts", fetch: api.fetch });

    await expect(jev.waehlen("x", { a: { anweisung: "?", optionen: { ja: "j", nein: "n" } } }, WER)).rejects.toThrow();
  });
  test("Ticket 343: eine Wahlfrage zu einem Bild schickt das Bild als Asset mit der Kopfzeile für Bilder und liefert alle Wahrscheinlichkeiten", async () => {
    const api = jevAttrappe({
      answers: { frage: { choice: "b", probabilities: { a: 0.2, b: 0.8 }, confidence: 0.6 } },
    });
    const jev = jevErstellen({ schluessel: "ts", fetch: api.fetch });
    const png = new Uint8Array([137, 80, 78, 71]);

    const wahl = await jev.bildWaehlen(png, { anweisung: "Was zeigt `bild`?", optionen: { a: "eins", b: "zwei" } }, WER);

    expect(wahl).toEqual({ wahl: "b", wahrscheinlichkeiten: { a: 0.2, b: 0.8 }, konfidenz: 0.6 });
    const [anfrage] = api.anfragen;
    expect(new Headers(anfrage?.init.headers).get("typesafe-danger-zone-images")).toBe("true");
    expect(JSON.parse(anfrage?.init.body as string)).toEqual({
      state: { bild: "bild-1" },
      model: "jev-latest",
      questions: { frage: { type: "choice", instructions: "Was zeigt `bild`?", criteria: { a: "eins", b: "zwei" } } },
      assets: { "bild-1": { type: "image", format: "png", data_base64: Buffer.from(png).toString("base64") } },
    });
  });
});
