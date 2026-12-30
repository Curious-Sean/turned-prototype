import { describe, expect, test } from "vitest";
import { entscheiderFest, type Entscheider } from "../src/server/entscheider";
import type { Mangel } from "../src/server/fragepruefung";
import { nurZahlenAllein } from "../src/server/zahlenpruefung";
import { ANTWORT_MIT_BEGRUENDUNG } from "./umgebung";

// Ticket 437: Der Code meldet jede Zahl in einem Bewertungspunkt ohne Exakt-Wert, der Entscheider urteilt, ob der Punkt einen
// Zusammenhang verlangt. Nur eine Zahl für sich allein ist ein Mangel.

const WER = { personId: "p", sessionId: "s" };
const KALIUM = "Kalium: 3,5 bis 5,0 mmol/l";
const DRAINAGE = "Erst wenn ein Paukenerguss länger als 3 Monate besteht, ist er chronisch und braucht wegen der Schwerhörigkeit eine Drainage";

/** Ein Entscheider, der einen Zusammenhang bei den Punkten in `imZusammenhang` sieht. `fragen` hält fest, welche Fragen er dazu sah. */
function entscheiderMit(imZusammenhang: string[]) {
  const fragen: string[] = [];
  const entscheider: Entscheider = {
    ...entscheiderFest(ANTWORT_MIT_BEGRUENDUNG),
    zusammenhangVerlangt: (frage, punkte) => {
      fragen.push(frage);
      return Promise.resolve(punkte.map((p) => imZusammenhang.includes(p)));
    },
  };
  return { entscheider, fragen };
}

const zahl = (punkt: number): Mangel => ({ art: "zahl", punkt, zahl: "3" });

describe("Zahlen in Bewertungspunkten", () => {
  test("eine Zahl für sich allein bleibt ein Mangel, eine im Zusammenhang nicht, andere Mängel bleiben", async () => {
    const { entscheider, fragen } = entscheiderMit([DRAINAGE]);
    const fehlt: Mangel = { art: "fundstelle_fehlt", punkt: 2 };

    const maengel = await nurZahlenAllein([zahl(1), zahl(2), fehlt], [{ frage: "Was gilt?", punkte: [KALIUM, DRAINAGE] }], entscheider, WER);

    expect(maengel).toEqual([zahl(1), fehlt]);
    expect(fragen).toEqual(["Was gilt?"]);
  });

  test("bei einer Aufgabe sieht der Entscheider die Frage der Etappe, zu der die Zahl gehört", async () => {
    const { entscheider, fragen } = entscheiderMit([]);
    const mangel: Mangel = { art: "zahl", punkt: 1, zahl: "3,5 bis 5,0", etappe: 2 };

    const maengel = await nurZahlenAllein(
      [mangel],
      [
        { frage: "Etappe eins?", punkte: [DRAINAGE] },
        { frage: "Etappe zwei?", punkte: [KALIUM] },
      ],
      entscheider,
      WER,
    );

    expect(maengel).toEqual([mangel]);
    expect(fragen).toEqual(["Etappe zwei?"]);
  });

  test("urteilt der Entscheider nicht darüber, ist eine Zahl kein Mangel", async () => {
    expect(await nurZahlenAllein([zahl(1)], [{ frage: "Was gilt?", punkte: [KALIUM] }], entscheiderFest(ANTWORT_MIT_BEGRUENDUNG), WER)).toEqual([]);
  });
});
