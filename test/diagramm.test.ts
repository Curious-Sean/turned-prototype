import { describe, expect, test } from "vitest";
import { mermaidZeichnen } from "../src/web/diagramm";
import { antwortZerlegen } from "../src/shared/antwort";

// Ticket 120: Pele zeichnet bestehende Mermaid-Diagramme. Beispiele aus dem Mockup, verkürzt.
const BEISPIELE: Record<string, string> = {
  ablauf: "flowchart TD\n  A[Ei finden] --> B[Warm halten]\n  B --> C{Geschlüpft?}\n  C -->|nein| B",
  mindmap: "mindmap\n  root((Thema))\n    Ei\n      Wärme\n    Feuer\n      Funken",
  sequenz: "sequenceDiagram\n  participant P as Pflegerin\n  participant D as Jungdrache\n  P->>D: stellt die Wasserschale hin\n  D-->>P: niest kleine Funken",
  einordnen:
    "quadrantChart\n  title Feuerübungen einordnen\n  x-axis Wenig Aufwand --> Viel Aufwand\n  y-axis Wenig Kontrolle --> Viel Kontrolle\n  quadrant-1 Stark, aber teuer\n  quadrant-2 Bester Start\n  quadrant-3 Schwach\n  quadrant-4 Vermeiden\n  Wasserschale: [0.3, 0.75]",
  zeitstrahl: "timeline\n  title Ablauf\n  Woche 1 : Ei warm halten\n  Woche 2 : Schlüpfen",
  zustaende: 'stateDiagram-v2\n  state "Ei" as I\n  state "Geschlüpft" as P\n  [*] --> I\n  I --> P: Wärme\n  P --> [*]',
  // Ticket 604: Typen der Machart "Schnell".
  verlauf: 'xychart-beta\n  title "Gewicht"\n  x-axis [Mo, Di, Mi]\n  y-axis "Gramm" 0 --> 90\n  bar [30, 50, 80]',
  anteile: 'pie\n  title Futter\n  "Fisch" : 60\n  "Beeren" : 40',
  phasen: "gantt\n  title Aufzucht\n  dateFormat YYYY-MM-DD\n  section Ei\n  Warm halten :a, 2026-01-01, 14d\n  Schlüpfen :after a, 3d",
};

describe("Diagramme im Gespräch (Ticket 120)", () => {
  test.each(Object.entries(BEISPIELE))("Pele zeichnet die Art %s als SVG", (_art, quelltext) => {
    const zeichnung = mermaidZeichnen(quelltext);
    expect(zeichnung.art).toBe("svg");
  });

  test("kaputter Mermaid-Text bleibt als Quelltext stehen", () => {
    expect(mermaidZeichnen("flowchart TD\n  A[[[ -->")).toMatchObject({ art: "quelltext" });
  });

  test("ein Mermaid-Block steht ausserhalb der Abschnitte, ein offener erscheint erst fertig", () => {
    const text = "Ablauf zu X:\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nA führt zu B. [D1 S. 1]";
    const zerlegt = antwortZerlegen(`${text}\n\n<frage>Was folgt?</frage>`);
    expect(zerlegt.diagramme).toEqual(["flowchart TD\n  A --> B"]);
    expect(zerlegt.abschnitte.map((a) => a.text).join(" ")).not.toContain("flowchart");
    expect(zerlegt.frage).toBe("Was folgt?");
    const offen = antwortZerlegen("Ablauf zu X:\n\n```mermaid\nflowchart TD\n  A -");
    expect(offen.diagramme).toBeUndefined();
    expect(offen.abschnitte.map((a) => a.text).join(" ")).not.toContain("flowchart");
  });
});
