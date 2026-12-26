import { describe, expect, test } from "vitest";
import { entscheiderFest, entscheiderMitJev, type Einordnung } from "../src/server/entscheider";
import { KostenlimitErreicht } from "../src/server/gateway";
import { jevErstellen, type Jev } from "../src/server/jev";
import type { Mangel } from "../src/server/fragepruefung";
import { nurZahlenAllein } from "../src/server/zahlenpruefung";

// Ticket 437: Der Code meldet jede Zahl in einem Bewertungspunkt ohne Exakt-Wert, Jev entscheidet, ob der Punkt einen
// Zusammenhang verlangt. Nur eine Zahl für sich allein ist ein Mangel. Die Werte stammen aus der Probe mit echtem Jev.

const WER = { personId: "p", sessionId: "s" };
const LEHRMODELL: Einordnung = {
  weiterleitung: "antwort",
  eigenerVersuch: true,
  diagrammArt: null,
  lernhandlung: "reaktiv",
  art: "antwort_ohne_begruendung",
  konfidenz: null,
};
const KALIUM = "Kalium: 3,5 bis 5,0 mmol/l";
const DRAINAGE = "Erst wenn ein Paukenerguss länger als 3 Monate besteht, ist er chronisch und braucht wegen der Schwerhörigkeit eine Drainage";

/** Jev, der jeder Aussage den Wert des Punkts gibt, den sie nennt. `lagen` hält fest, was er dazu sah. */
function jevMit(werte: Record<string, number> | "ausfall") {
  const lagen: string[] = [];
  const jev = jevErstellen({
    schluessel: "ts-test",
    fetch: (_url, init) => {
      if (werte === "ausfall") return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      const { state, questions } = JSON.parse(init?.body as string) as { state: string; questions: Record<string, { instructions: string }> };
      lagen.push(state);
      const answers = Object.fromEntries(
        Object.entries(questions).map(([id, q]) => [id, { noul: Object.entries(werte).find(([punkt]) => q.instructions.endsWith(punkt))?.[1] ?? 0 }]),
      );
      return Promise.resolve(new Response(JSON.stringify({ answers })));
    },
  });
  return { jev, lagen };
}

const mitJev = (jev: Jev) => entscheiderMitJev({ jev, lehrmodell: entscheiderFest(LEHRMODELL), schwelle: 0.7 });
const zahl = (punkt: number): Mangel => ({ art: "zahl", punkt, zahl: "3" });

describe("Zahlen in Bewertungspunkten", () => {
  test("eine Zahl für sich allein bleibt ein Mangel, eine im Zusammenhang nicht, andere Mängel bleiben", async () => {
    const { jev, lagen } = jevMit({ [KALIUM]: 0.3, [DRAINAGE]: 0.66 });
    const fehlt: Mangel = { art: "fundstelle_fehlt", punkt: 2 };

    const maengel = await nurZahlenAllein([zahl(1), zahl(2), fehlt], [{ frage: "Was gilt?", punkte: [KALIUM, DRAINAGE] }], mitJev(jev), WER);

    expect(maengel).toEqual([zahl(1), fehlt]);
    expect(lagen).toHaveLength(1);
    expect(lagen[0]).toContain("Was gilt?");
  });

  test("bei einer Aufgabe sieht Jev die Frage der Etappe, zu der die Zahl gehört", async () => {
    const { jev, lagen } = jevMit({ [KALIUM]: 0.3 });
    const mangel: Mangel = { art: "zahl", punkt: 1, zahl: "3,5 bis 5,0", etappe: 2 };

    const maengel = await nurZahlenAllein(
      [mangel],
      [
        { frage: "Etappe eins?", punkte: [DRAINAGE] },
        { frage: "Etappe zwei?", punkte: [KALIUM] },
      ],
      mitJev(jev),
      WER,
    );

    expect(maengel).toEqual([mangel]);
    expect(lagen).toHaveLength(1);
    expect(lagen[0]).toContain("Etappe zwei?");
  });

  test("fällt Jev aus oder gibt es ihn nicht, ist eine Zahl kein Mangel, am Kostenlimit stoppt der Ablauf", async () => {
    const fragen = [{ frage: "Was gilt?", punkte: [KALIUM] }];
    expect(await nurZahlenAllein([zahl(1)], fragen, mitJev(jevMit("ausfall").jev), WER)).toEqual([]);
    expect(await nurZahlenAllein([zahl(1)], fragen, entscheiderFest(LEHRMODELL), WER)).toEqual([]);
    const amLimit: Jev = { ...jevMit({}).jev, bewerten: () => Promise.reject(new KostenlimitErreicht(new Date())) };
    await expect(nurZahlenAllein([zahl(1)], fragen, mitJev(amLimit), WER)).rejects.toThrow(KostenlimitErreicht);
  });
});
