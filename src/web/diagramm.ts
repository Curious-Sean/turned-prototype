import { register, render } from "pele/core";
import flowchart from "pele/diagrams/flowchart";
import gantt from "pele/diagrams/gantt";
import mindmap from "pele/diagrams/mindmap";
import pie from "pele/diagrams/pie";
import quadrantChart from "pele/diagrams/quadrantChart";
import sequence from "pele/diagrams/sequence";
import state from "pele/diagrams/state";
import timeline from "pele/diagrams/timeline";
import xychart from "pele/diagrams/xychart";
import type { Zeichnung } from "./plandiagramm";

// Ticket 120: Turnys Diagramme im Gespräch. Pele rendert die Typen, die Turny in der Machart "Schnell" schreibt
// (diagramm-anleitung.ts). Rendert Pele nicht, steht der Quelltext da (04-oberflaeche.md).

for (const typ of [flowchart, gantt, mindmap, pie, quadrantChart, sequence, state, timeline, xychart]) register(typ);

/** Zeichnet einen Mermaid-Text mit Pele. Pele maskiert jeden Text im SVG. */
export function mermaidZeichnen(quelltext: string): Zeichnung {
  try {
    return { art: "svg", svg: render(quelltext).svg };
  } catch {
    return { art: "quelltext", quelltext };
  }
}

/** Ticket 604: warum Pele einen Mermaid-Text nicht zeichnet, für Turnys zweiten Anlauf. null: Pele zeichnet ihn. */
export function mermaidFehler(quelltext: string): string | null {
  try {
    render(quelltext);
    return null;
  } catch (fehler) {
    return (fehler instanceof Error ? fehler.message : String(fehler)).slice(0, 300);
  }
}
