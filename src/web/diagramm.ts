import { register, render } from "pele/core";
import flowchart from "pele/diagrams/flowchart";
import mindmap from "pele/diagrams/mindmap";
import quadrantChart from "pele/diagrams/quadrantChart";
import sequence from "pele/diagrams/sequence";
import state from "pele/diagrams/state";
import timeline from "pele/diagrams/timeline";
import type { Zeichnung } from "./plandiagramm";

// Ticket 120: Turnys Diagramme im Gespräch. Pele rendert die Typen der sechs Arten unter "Visualisieren als …" wie im
// Mockup. Rendert Pele nicht, steht der Quelltext da (04-oberflaeche.md).

for (const typ of [flowchart, mindmap, quadrantChart, sequence, state, timeline]) register(typ);

/** Zeichnet einen Mermaid-Text mit Pele. Pele maskiert jeden Text im SVG. */
export function mermaidZeichnen(quelltext: string): Zeichnung {
  try {
    return { art: "svg", svg: render(quelltext).svg };
  } catch {
    return { art: "quelltext", quelltext };
  }
}
