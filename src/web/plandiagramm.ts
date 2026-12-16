import { register, render } from "pele/core";
import flowchart from "pele/diagrams/flowchart";
import type { PlanSchritt, SchrittStatus, Sprache } from "../shared/schemas";
import { uebersetzen, type Schluessel } from "../shared/woerterbuch";

// Der Plan einer Session als Diagramm, siehe 03-lernablauf.md, "Ablauf einer Session", Schritt 1: Der Code
// speichert den Plan als Tabelle und zeichnet ihn als Graph. Pele rendert den Mermaid-Text (01-architektur.md).
// Aussehen wie im Mockup: ein Kasten pro Schritt, ein Pfeil pro Voraussetzung, Grundlagen grau und gepunktet.

register(flowchart);

const STATUS_TEXT: Record<SchrittStatus, Schluessel> = {
  offen: "plan.status.offen",
  laeuft: "plan.status.laeuft",
  erledigt: "plan.status.erledigt",
  ausgelassen: "plan.status.ausgelassen",
};

/** Farben der Kästen aus dem Mockup, je Status. Eine Grundlage ist grau und gepunktet, gleich welcher Status. */
const KLASSEN = [
  "classDef offen fill:#FBFAF6,stroke:#C9C3B4,color:#1F1D18",
  "classDef laeuft fill:#00A676,stroke:#006C4B,color:#FFFFFF",
  "classDef erledigt fill:#E3F1E8,stroke:#00A676,color:#065F46",
  "classDef ausgelassen fill:#EFECE4,stroke:#C9C3B4,color:#8A8475,stroke-dasharray:5 4",
  "classDef grundlage fill:#E4DFD3,stroke:#B9B3A4,color:#4A463D,stroke-dasharray:2 2",
];

/** Text für ein Mermaid-Label in Anführungszeichen. Mermaid liest #quot; und Co. als Zeichen, nicht als Syntax. */
function label(text: string): string {
  return text.replaceAll("#", "#35;").replaceAll('"', "#quot;").replaceAll("<", "#lt;").replaceAll(">", "#gt;");
}

/** Ein Schritt ist eine Grundlage, wenn er nur Grundlagen trägt, wie im Mockup. */
function istGrundlage(s: PlanSchritt): boolean {
  return s.lernziele.length > 0 && s.lernziele.every((l) => l.grundlage);
}

/** Der Plan als Mermaid-Flussdiagramm von links nach rechts. */
export function planAlsMermaid(plan: PlanSchritt[], sprache: Sprache): string {
  const zeilen = ["flowchart LR"];
  for (const s of plan) {
    const status = uebersetzen(sprache, STATUS_TEXT[s.status]);
    const unten = [
      ...(s.lernziele.length > 0 ? [s.lernziele.map((l) => l.kurznummer).join(" ")] : []),
      ...(istGrundlage(s) ? [uebersetzen(sprache, "plan.grundlage")] : []),
      status,
    ].join(" · ");
    const klasse = istGrundlage(s) ? "grundlage" : s.status;
    zeilen.push(`  s${String(s.nr)}["${label(`${String(s.nr)} · ${s.name}`)}<br/>${label(unten)}"]:::${klasse}`);
  }
  for (const s of plan) {
    for (const v of s.voraussetzungen) zeilen.push(`  s${String(v)} --> s${String(s.nr)}`);
  }
  zeilen.push(...KLASSEN.map((k) => `  ${k}`));
  return zeilen.join("\n");
}

/** Das gezeichnete Diagramm, oder der Mermaid-Text, wenn Pele ihn nicht rendert (04-oberflaeche.md). */
export type Zeichnung = { art: "svg"; svg: string } | { art: "quelltext"; quelltext: string };

/** Zeichnet den Plan mit Pele. */
export function planZeichnen(plan: PlanSchritt[], sprache: Sprache): Zeichnung {
  const quelltext = planAlsMermaid(plan, sprache);
  try {
    return { art: "svg", svg: render(quelltext).svg };
  } catch {
    return { art: "quelltext", quelltext };
  }
}
