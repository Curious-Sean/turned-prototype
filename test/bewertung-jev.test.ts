import { describe, expect, test } from "vitest";
import type { z } from "zod";
import { antwortBewerten, type Bewertungsauftrag } from "../src/server/bewertung";
import type { Begruendungsurteil, Entscheider, Punkturteil } from "../src/server/entscheider";
import type { Auftrag, Gateway } from "../src/server/gateway";

// Ticket 91: Jev urteilt zuerst, pro Bewertungspunkt und zur Begründung. Das Lehrmodell urteilt nur über das, was Jev
// unter der Schwelle lässt (ADR 0002, Ergänzung vom 15.12.2026).
// Das Lehrmodell ist ein Gateway mit festen Antworten der Reihe nach, Jev ein Entscheider mit festen Urteilen pro Punkt.

/** Ein Gateway, das `geformt` der Reihe nach mit `antworten` beantwortet und jeden Auftrag festhält. */
function lehrmodell(antworten: unknown[]) {
  const auftraege: Auftrag[] = [];
  const gateway: Gateway = {
    antworten: () => Promise.reject(new Error("nicht erwartet")),
    liestBilder: () => Promise.resolve(true),
    tonModell: () => Promise.resolve(null),
    geformt: <T>(auftrag: Auftrag, schema: z.ZodType<T>) => {
      auftraege.push(auftrag);
      return Promise.resolve(schema.parse(antworten.shift()));
    },
  };
  return { gateway, auftraege };
}

/** Jev sagt sicher, die Begründung sei nicht ganz falsch. */
const BEGRUENDUNG_TRAEGT: Begruendungsurteil = { ganzFalsch: false, wahrscheinlichkeit: 0.94 };

/** Jev, der jedem Punkt das Urteil aus `urteile` gibt, der Begründung `begruendung`, und jede Lage festhält. */
function jev(urteile: (Punkturteil | null)[], begruendung: Begruendungsurteil | null = BEGRUENDUNG_TRAEGT) {
  const lagen: string[] = [];
  const entscheider: Entscheider = {
    einordnen: () => Promise.reject(new Error("nicht erwartet")),
    punkteBeurteilen: (lage) => {
      lagen.push(lage);
      return Promise.resolve({ punkte: urteile, begruendung });
    },
  };
  return { entscheider, lagen };
}

const AUFTRAG: Bewertungsauftrag = {
  personId: "p",
  sessionId: "s",
  frage: "Was macht ein ACE-Hemmer mit der Nachlast, und was folgt daraus für das Herz?",
  punkte: ["ACE-Hemmer senken die Nachlast", "Das Herz pumpt mit weniger Kraft"],
  antwort: "Die Nachlast sinkt, das Herz muss stärker pumpen.",
  sicherheit: 90,
  hinweise: 0,
  frageArt: "lernzielfrage",
  erklaert: true,
};

const SICHER_VORHANDEN: Punkturteil = { urteil: "vorhanden", wahrscheinlichkeit: 0.97 };

describe("Jev urteilt zuerst, das Lehrmodell nur unter der Schwelle", () => {
  test("liegt Jev überall über der Schwelle und sagt nirgends falsch, bewertet der Code ohne Aufruf des Lehrmodells", async () => {
    const { gateway, auftraege } = lehrmodell([]);
    const { entscheider, lagen } = jev([SICHER_VORHANDEN, { urteil: "fehlt", wahrscheinlichkeit: 0.93 }]);

    const b = await antwortBewerten(gateway, AUFTRAG, entscheider);

    expect(auftraege).toHaveLength(0);
    expect(lagen).toHaveLength(1);
    expect(lagen[0]).toContain("Bewertungspunkte:\n1. ACE-Hemmer senken die Nachlast\n2. Das Herz pumpt mit weniger Kraft");
    expect(lagen[0]).toContain("Antwort der Person:\nDie Nachlast sinkt, das Herz muss stärker pumpen.");
    expect(b.ergebnis).toBe("teilweise");
    expect(b.punkte).toMatchObject([
      { nr: 1, urteil: "vorhanden", von: "jev", wahrscheinlichkeit: 0.97 },
      { nr: 2, urteil: "fehlt", von: "jev", wahrscheinlichkeit: 0.93 },
    ]);
  });

  test("einen Punkt unter der Schwelle urteilt das Lehrmodell, und nur diesen", async () => {
    const { gateway, auftraege } = lehrmodell([{ punkte: [{ nr: 2, urteil: "vorhanden" }] }]);
    const { entscheider } = jev([SICHER_VORHANDEN, null]);

    const b = await antwortBewerten(gateway, AUFTRAG, entscheider);

    expect(b.ergebnis).toBe("richtig");
    expect(b.punkte).toMatchObject([
      { nr: 1, urteil: "vorhanden", von: "jev", wahrscheinlichkeit: 0.97 },
      { nr: 2, urteil: "vorhanden", von: "lehrmodell", wahrscheinlichkeit: null },
    ]);
    expect(auftraege).toHaveLength(1);
    expect(auftraege[0]?.verlauf[0]?.text).toMatch(/\n\nZu beurteilen: Punkt 2$/);
  });

  test("das Lehrmodell muss genau die offenen Punkte beurteilen", async () => {
    const { gateway } = lehrmodell([{ punkte: [{ nr: 1, urteil: "vorhanden" }, { nr: 2, urteil: "vorhanden" }] }]);

    await expect(antwortBewerten(gateway, AUFTRAG, jev([SICHER_VORHANDEN, null]).entscheider)).rejects.toThrow();
  });

  test("sagt Jev sicher, die Begründung sei ganz falsch, ist ein richtiges Ergebnis falsch, ohne Aufruf des Lehrmodells", async () => {
    const { gateway, auftraege } = lehrmodell([]);
    const { entscheider } = jev([SICHER_VORHANDEN, SICHER_VORHANDEN], { ganzFalsch: true, wahrscheinlichkeit: 0.92 });

    const b = await antwortBewerten(gateway, AUFTRAG, entscheider);

    expect(b.ergebnis).toBe("falsch");
    expect(auftraege).toHaveLength(0);
  });

  test("liegt Jevs Urteil zur Begründung unter der Schwelle, entscheidet das Lehrmodell nur diese Frage", async () => {
    const { gateway, auftraege } = lehrmodell([{ punkte: [], begruendungFalsch: true }]);
    const { entscheider } = jev([SICHER_VORHANDEN, SICHER_VORHANDEN], null);

    const b = await antwortBewerten(gateway, AUFTRAG, entscheider);

    expect(b).toMatchObject({ ergebnis: "falsch", begruendungFalsch: true });
    expect(b.punkte.map((p) => p.von)).toEqual(["jev", "jev"]);
    expect(auftraege[0]?.verlauf[0]?.text).toMatch(/\n\nZu beurteilen: die Begründung$/);
  });

  test("sagt Jev falsch, schreibt das Lehrmodell nur Aussage und Ursache, im kurzen Aufruf", async () => {
    const { gateway, auftraege } = lehrmodell([{ aussage: "das Herz muss stärker pumpen", ursache: "Verwechslung von Vorlast und Nachlast" }]);
    const { entscheider } = jev([SICHER_VORHANDEN, { urteil: "falsch", wahrscheinlichkeit: 0.96 }]);

    const b = await antwortBewerten(gateway, AUFTRAG, entscheider);

    expect(b).toMatchObject({ ergebnis: "teilweise", fehlvorstellung: true });
    expect(b.punkte[1]).toEqual({
      nr: 2,
      urteil: "falsch",
      aussage: "das Herz muss stärker pumpen",
      ursache: "Verwechslung von Vorlast und Nachlast",
      nichtGefragt: false,
      von: "jev",
      wahrscheinlichkeit: 0.96,
    });
    expect(auftraege).toHaveLength(1);
    const nachricht = auftraege[0]?.verlauf[0]?.text ?? "";
    expect(nachricht).toContain("Falscher Bewertungspunkt:\nDas Herz pumpt mit weniger Kraft");
    expect(nachricht).toContain("Antwort der Person:\nDie Nachlast sinkt, das Herz muss stärker pumpen.");
  });

  test("scheitert der kurze Aufruf, bleibt das Urteil falsch ohne Aussage und Ursache", async () => {
    const { gateway } = lehrmodell([{ aussage: "" }]);
    const { entscheider } = jev([SICHER_VORHANDEN, { urteil: "falsch", wahrscheinlichkeit: 0.96 }]);

    const b = await antwortBewerten(gateway, AUFTRAG, entscheider);

    expect(b.punkte[1]).toMatchObject({ urteil: "falsch", aussage: null, ursache: null, von: "jev" });
  });

  test("fällt Jev aus, urteilt das Lehrmodell über alles, mit der Nachricht wie ohne Jev", async () => {
    const { gateway, auftraege } = lehrmodell([{ punkte: [{ nr: 1, urteil: "vorhanden" }, { nr: 2, urteil: "fehlt" }], begruendungFalsch: false }]);
    const ausfall: Entscheider = { einordnen: () => Promise.reject(new Error("nicht erwartet")), punkteBeurteilen: () => Promise.reject(new Error("HTTP 503")) };

    const b = await antwortBewerten(gateway, AUFTRAG, ausfall);

    expect(b.ergebnis).toBe("teilweise");
    expect(b.punkte.map((p) => p.von)).toEqual(["lehrmodell", "lehrmodell"]);
    expect(auftraege[0]?.verlauf[0]?.text).not.toContain("Zu beurteilen");
  });

  test("mit Skizze urteilt das Lehrmodell allein, denn Jev sieht keine Bilder", async () => {
    const { gateway } = lehrmodell([{ punkte: [{ nr: 1, urteil: "vorhanden" }, { nr: 2, urteil: "vorhanden" }], begruendungFalsch: false }]);
    const { entscheider, lagen } = jev([{ urteil: "fehlt", wahrscheinlichkeit: 0.99 }, { urteil: "fehlt", wahrscheinlichkeit: 0.99 }]);

    const b = await antwortBewerten(gateway, { ...AUFTRAG, skizze: new Uint8Array([1, 2, 3]) }, entscheider);

    expect(b.ergebnis).toBe("richtig");
    expect(b.punkte.map((p) => p.von)).toEqual(["lehrmodell", "lehrmodell"]);
    expect(lagen).toHaveLength(0);
  });
});

// Ticket 89, "Frage zu eng": Der Code nimmt "nicht gefragt" nur bei der Antwort auf die Lernzielfrage an, nie neben
// einem falschen Punkt und nie für alle Punkte. Das gilt unverändert, wenn Jev urteilt.
describe("die Grenzen für nicht gefragt gelten auch für Jevs Urteile", () => {
  const NICHT_GEFRAGT: Punkturteil = { urteil: "nicht_gefragt", wahrscheinlichkeit: 0.95 };

  test("bei der Lernzielfrage zählt Jevs nicht gefragt nicht als Lücke", async () => {
    const b = await antwortBewerten(lehrmodell([]).gateway, AUFTRAG, jev([SICHER_VORHANDEN, NICHT_GEFRAGT]).entscheider);

    expect(b.ergebnis).toBe("richtig");
    expect(b.punkte[1]).toMatchObject({ urteil: "fehlt", nichtGefragt: true, von: "jev" });
  });

  test("in der Schleife ist Jevs nicht gefragt eine Lücke", async () => {
    const schleife = { ...AUFTRAG, hinweise: 1, schleife: { vorherVorhanden: false } };
    const b = await antwortBewerten(lehrmodell([]).gateway, schleife, jev([SICHER_VORHANDEN, NICHT_GEFRAGT]).entscheider);

    expect(b.ergebnis).toBe("teilweise");
    expect(b.punkte[1]).toMatchObject({ urteil: "fehlt", nichtGefragt: false });
  });

  test("neben einem falschen Punkt und für alle Punkte ist nicht gefragt eine Lücke", async () => {
    const analyse = { aussage: "steigt", ursache: "Verwechslung" };
    const nebenFalsch = await antwortBewerten(
      lehrmodell([analyse]).gateway,
      AUFTRAG,
      jev([{ urteil: "falsch", wahrscheinlichkeit: 0.95 }, NICHT_GEFRAGT]).entscheider,
    );
    const alle = await antwortBewerten(lehrmodell([]).gateway, AUFTRAG, jev([NICHT_GEFRAGT, NICHT_GEFRAGT]).entscheider);

    expect(nebenFalsch.punkte[1]).toMatchObject({ urteil: "fehlt", nichtGefragt: false });
    expect(alle.ergebnis).toBe("falsch");
    expect(alle.punkte.map((p) => p.nichtGefragt)).toEqual([false, false]);
  });
});
