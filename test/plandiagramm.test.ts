import { describe, expect, test } from "vitest";
import { planZeichnen } from "../src/web/plandiagramm";
import type { PlanSchritt } from "../src/shared/schemas";

// Plan als Diagramm, Ticket 12: Der Code speichert den Plan als Tabelle, Pele zeichnet ihn (01-architektur.md).
// Wie im Mockup: ein Kasten pro Schritt mit Nummer, Name, Lernzielen und Status, ein Pfeil pro Voraussetzung,
// Grundlagen grau mit gepunktetem Rahmen.

function lernziel(kurznummer: string, grundlage = false) {
  return { id: crypto.randomUUID(), kurznummer, wortlaut: `Wortlaut ${kurznummer}`, grundlage };
}

const PLAN: PlanSchritt[] = [
  { nr: 1, name: "Was eine Herzinsuffizienz ist", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [lernziel("L4", true)] },
  { nr: 2, name: "Ursachen", status: "offen", voraussetzungen: [1], gruppe: null, lernziele: [lernziel("L1"), lernziel("L2")] },
  { nr: 3, name: "ACE-Hemmer", status: "offen", voraussetzungen: [1, 2], gruppe: null, lernziele: [lernziel("L3")] },
];

/** Text im SVG, wie der Browser ihn zeigt. */
function entschluesselt(text: string): string {
  return text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
}

/** Die Kästen des Diagramms mit ihren Klassen und ihrem Text, in der Reihenfolge des SVG. */
function kaesten(svg: string): { klassen: string; text: string }[] {
  return [...svg.matchAll(/<g class="pele-node ([^"]*)" data-id="[^"]*"[^>]*>(.*?)<\/g>/g)].map(([, klassen, inhalt]) => ({
    klassen: klassen ?? "",
    text: [...(inhalt ?? "").matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map(([, t]) => entschluesselt(t ?? "")).join(" "),
  }));
}

/** Die Pfeile des Diagramms als "L_von_nach_0", wie Pele sie benennt. */
function pfeile(svg: string): string[] {
  return [...svg.matchAll(/<g class="pele-edge" data-id="([^"]*)"/g)].map(([, id]) => id ?? "").sort();
}

describe("Plan als Diagramm", () => {
  test("ein Kasten pro Schritt mit Nummer, Name, Kurznummern und Status, Grundlagen erkennbar", () => {
    const ergebnis = planZeichnen(PLAN, "de");
    if (ergebnis.art !== "svg") throw new Error(ergebnis.quelltext);

    const k = kaesten(ergebnis.svg);
    expect(k.map((x) => x.text)).toEqual([
      "1 · Was eine Herzinsuffizienz ist L4 · Grundlage · läuft",
      "2 · Ursachen L1 L2 · offen",
      "3 · ACE-Hemmer L3 · offen",
    ]);
    expect(k[0]?.klassen).toContain("grundlage");
    expect(k[1]?.klassen).not.toContain("grundlage");
  });

  test("ein Pfeil von jeder Voraussetzung zum Schritt, der auf ihr aufbaut", () => {
    const ergebnis = planZeichnen(PLAN, "de");
    if (ergebnis.art !== "svg") throw new Error(ergebnis.quelltext);

    expect(pfeile(ergebnis.svg)).toEqual(["L_s1_s2_0", "L_s1_s3_0", "L_s2_s3_0"]);
  });

  test("Anführungszeichen und spitze Klammern im Namen erscheinen wörtlich", () => {
    const ergebnis = planZeichnen(
      [{ nr: 1, name: 'Der "Frank-Starling" <Mechanismus>', status: "offen", voraussetzungen: [], gruppe: null, lernziele: [] }],
      "de",
    );
    if (ergebnis.art !== "svg") throw new Error(ergebnis.quelltext);

    expect(kaesten(ergebnis.svg)[0]?.text).toContain('Der "Frank-Starling" <Mechanismus>');
  });
});
