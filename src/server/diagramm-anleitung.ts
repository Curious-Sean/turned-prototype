import type { ChatMachart, DiagrammArt, DiagrammWahl } from "../shared/schemas";

// Ticket 602: wie Turny ein Diagramm als SVG zeichnet. Gekürzt nach dem Skill "diagram-design" 2.6, Lizenz MIT, mit den
// Farben von Turned. Im Auftrag stehen nur der Kern und die Formen der gewählten Art: Der ganze Skill brauchte in der
// Probe vom 27.12.2026 50 bis 216 Sekunden je Diagramm.

/** Je Form des Skills, wann sie trägt und wie sie gebaut ist. */
const FORMEN = {
  flowchart: "Flussdiagramm, wenn Entscheidungen den Weg bestimmen: von oben nach unten, Start und Ende als Oval (rx = halbe Höhe), Schritt als Kasten, Entscheidung als Raute mit höchstens drei beschrifteten Ausgängen.",
  prozess: "Schrittfolge ohne Entscheidung: nummerierte Kästen in einer Richtung, ab fünf Schritten von oben nach unten.",
  swimlane: "Spuren, wenn mehrere Beteiligte handeln: je Beteiligtem eine Spur mit Namen am Rand, der Übergang zwischen Spuren trägt den Akzent.",
  sequenz: "Sequenz, wenn Beteiligte sich nacheinander etwas schicken: Köpfe oben, senkrechte gestrichelte Lebenslinien, waagrechte beschriftete Pfeile, die Zeit läuft nach unten, Antworten gestrichelt.",
  kreislauf: "Kreislauf, wenn das Ende wieder den Anfang auslöst: drei bis sechs Kästen im Kreis, Pfeile im Uhrzeigersinn, in der Mitte, was der Kreislauf bewirkt.",
  baum: "Baum für Hierarchie und Mindmap: Wurzel oben oder links, rechtwinklige Linien ohne Pfeilspitze, höchstens drei Ebenen.",
  rahmen: "Ineinanderliegende Rahmen für Enthaltensein: drei bis fünf Rahmen mit 28 Einzug, der Name oben links im Rahmen.",
  ebenen: "Ebenen für Schichten, die aufeinander bauen: vier bis sechs gleich breite Bänder, 60 hoch, links der Name, rechts, was die Ebene tut.",
  wirkungsnetz: "Wirkungsnetz: Ursachen links, Folgen rechts, jeder Pfeil mit der Art der Wirkung, etwa hemmt oder steigert.",
  ishikawa: "Ishikawa, wenn viele Ursachen eine Wirkung haben: waagrechte Achse zur Wirkung rechts, je Gruppe von Ursachen ein schräger Ast.",
  vierfelder: "Vier Felder, wenn zwei Merkmale die Dinge ordnen: zwei Achsen mit benannten Enden, jedes Ding als Punkt mit Namen in seinem Feld.",
  mengenkreise: "Zwei oder drei überlappende Kreise für Gemeinsames und Eigenes: Namen ausserhalb, in jedem Feld, was dort gilt.",
  tabelle: "Gegenüberstellung nach denselben Merkmalen: je Ding eine Spalte, je Merkmal eine Zeile, die Zeile mit dem entscheidenden Unterschied trägt den Akzent.",
  netz: "Netzdiagramm für zwei oder drei Dinge, die das Material an drei bis sechs Merkmalen bemisst.",
  zeitstrahl: "Zeitstrahl für Ereignisse: waagrechte Achse, Abstände im Massstab der Zeit, Beschriftung abwechselnd oben und unten.",
  zustaende: "Zustände: je Zustand ein Kasten, Start als gefüllter Punkt, Ende als Punkt im Ring, jeder Übergang mit seinem Auslöser.",
  gantt: "Balkenplan für Phasen, die sich überlappen: Zeitachse oben, je Phase ein Balken in eigener Zeile.",
  balken: "Balken zum Vergleich von Grössen: Achse ab 0, der Wert am Balken.",
  linie: "Linie für einen Verlauf: Achsen mit Einheit, der Name am Ende jeder Linie.",
  fluss: "Mengenfluss, wenn sich eine Menge aufteilt: Bänder, deren Breite der Menge entspricht.",
  anteile: "Anteile an einem Ganzen: Rechteck, aufgeteilt in Flächen nach Anteil.",
} as const;

/** Welche Formen zu welcher Art gehören. Turny wählt darunter. */
const FORMEN_DER_ART: Record<Exclude<DiagrammArt, "ueberblick" | "eigene">, readonly (keyof typeof FORMEN)[]> = {
  ablauf: ["flowchart", "prozess", "swimlane", "sequenz", "kreislauf"],
  begriffe: ["baum", "rahmen", "ebenen"],
  ursachen: ["wirkungsnetz", "ishikawa", "kreislauf"],
  vergleich: ["tabelle", "vierfelder", "mengenkreise", "netz"],
  zeit: ["zeitstrahl", "zustaende", "gantt"],
  mengen: ["balken", "linie", "fluss", "anteile"],
};

const liste = (formen: readonly (keyof typeof FORMEN)[]) => formen.map((f) => `- ${FORMEN[f]}`).join("\n");

const ZAHLEN = "Jede Zahl steht so im Material, und Längen und Flächen sind ihr proportional. Hat das Material zum Gewünschten keine Zahlen, zeichnest du den Zusammenhang ohne Zahlen und sagst das im Satz unter dem Block.";

/** Umfang und Formen einer Art. */
function formDerArt(art: DiagrammWahl): string {
  if (art === "ueberblick") {
    return `Form: Karte über mehrere Teilgebiete, viewBox="0 0 960 H". Je Teilgebiet ein Rahmen, 272 breit, in drei Spalten bei x = 16, 344 und 672, höchstens zwei Reihen mit 72 Abstand. Oben im Rahmen sein Name (16, fett), darunter zwei bis vier tragende Begriffe als Kästen, 240 breit und 40 hoch, im Abstand von 52. Höchstens sechs Teilgebiete, bei mehr fasst du verwandte zusammen. Zwischen den Rahmen drei bis sechs beschriftete Pfeile in den freien Gassen, von Rahmen zu benachbartem Rahmen: Sie sagen, wie die Teilgebiete zusammenhängen. Die Beschriftung einer 56 breiten Gasse steht über dem Pfeil, in Zeilen von höchstens sieben Zeichen.`;
  }
  const umfang = "Umfang: fünf bis neun Kästen, ein Gedanke. Was darüber hinausgeht, lässt du weg.";
  if (art === "eigene") return `${umfang}\nForm: die, die die Bitte nennt. Andere Beispiele für den Aufbau einer Form:\n${liste(["flowchart", "baum", "wirkungsnetz"])}\nFür Zahlen gilt: ${ZAHLEN}`;
  const formen = art === "automatisch" ? (Object.keys(FORMEN) as (keyof typeof FORMEN)[]) : FORMEN_DER_ART[art];
  const zahlen = art === "automatisch" || art === "mengen" ? `\nBei Balken, Linie, Mengenfluss, Anteilen und Netzdiagramm: ${ZAHLEN}` : "";
  return `${umfang}\nForm: Wähle die, deren Bau die Beziehung zeigt:\n${liste(formen)}${zahlen}`;
}

/** Der Mermaid-Typ je Art, für "schnell" (Ticket 604). Pele zeichnet nur die Typen, die src/web/diagramm.ts anmeldet. */
const MERMAID_TYP: Record<Exclude<DiagrammWahl, "automatisch" | "eigene" | "ueberblick">, string> = {
  ablauf: "flowchart TD, oder sequenceDiagram, wenn sich Beteiligte nacheinander etwas schicken",
  begriffe: "mindmap, oder flowchart TD für eine Hierarchie",
  ursachen: "flowchart TD",
  vergleich: "quadrantChart, wenn zwei Merkmale die Dinge ordnen, sonst flowchart TD mit einem Knoten für das Gemeinsame und je einem für das Eigene jedes Dings",
  zeit: "timeline für Ereignisse, stateDiagram-v2 für Zustände, gantt für Phasen, die sich überlappen",
  mengen: "xychart-beta mit genau einer Reihe für Grössen und Verläufe, pie für Anteile",
};

const MERMAID_TYPEN = "flowchart TD, mindmap, sequenceDiagram, quadrantChart, timeline, stateDiagram-v2, gantt, xychart-beta oder pie";

/** Die Regeln für ein Diagramm in Mermaid. Schneller, aber Mermaid setzt die Kästen selbst. */
function mermaidAnleitung(art: DiagrammWahl): string {
  const typ =
    art === "automatisch"
      ? `Wähle den Typ, dessen Form die Beziehung zeigt: ${MERMAID_TYPEN}.`
      : art === "eigene"
        ? `Wähle den Typ, der der gewünschten Form am nächsten kommt: ${MERMAID_TYPEN}.`
        : art === "ueberblick"
          ? 'Typ flowchart TD. Es ist eine Karte: je Teilgebiet ein Knoten mit seinem Namen und zwei bis vier tragenden Begriffen, je Begriff eine Zeile, etwa A["<b>Teig</b><br/>Glutennetz<br/>Stockgare"]. Höchstens sechs Teilgebiete, bei mehr fasst du verwandte zusammen. Dazwischen fünf bis acht beschriftete Pfeile, höchstens drei davon aus demselben Knoten.'
          : `Typ ${MERMAID_TYP[art]}.`;
  return `<zeichnen>
Du schreibst das Diagramm als einen Codeblock \`\`\`mermaid. ${typ} ${art === "ueberblick" ? "Eine Zeile" : "Ein Knoten"} hat höchstens ${art === "ueberblick" ? "vier" : "acht"} Wörter.${art === "ueberblick" || art === "mengen" ? "" : " Ein Netz aus höchstens zwölf Knoten, alle miteinander verbunden, höchstens vier nebeneinander."} Jede Beschriftung steht in Anführungszeichen, wo der Typ sie erlaubt.${art === "mengen" || art === "automatisch" || art === "eigene" ? ` Für Diagramme mit Zahlen gilt: ${ZAHLEN}` : ""}
</zeichnen>`;
}

/** Die Regeln zum Zeichnen in der gewählten Machart. */
export function diagrammAnleitung(art: DiagrammWahl, machart: ChatMachart): string {
  return machart === "schnell" ? mermaidAnleitung(art) : svgAnleitung(art);
}

/** Die Regeln zum Zeichnen als SVG. Was gezeigt wird, sagt der anpassbare Text "Diagramme" (anweisungen.ts), hier steht nur das Wie. */
function svgAnleitung(art: DiagrammWahl): string {
  return `<zeichnen>
Du schreibst das Diagramm von Hand als ein SVG im Codeblock \`\`\`svg. Leg zuerst Spalten und Reihen fest, dann setz Kästen, dann Linien.

${formDerArt(art)}

Text passt in seinen Kasten: Ein Zeichen ist 0,6 mal die Schriftgrösse breit. Ein Kasten mit 14er-Schrift braucht je Zeichen 8,4 plus 24 Rand, bei 160 Breite also höchstens 16 Zeichen je Zeile. Längeres teilst du auf zwei <text> im Abstand von 18 auf und machst den Kasten höher. Schriftgrösse 14, für Nebentext 12, nie kleiner.
Linien laufen waagrecht, senkrecht oder rechtwinklig geknickt durch freie Flächen, im Kreislauf als Bogen. Sie beginnen und enden am Rand eines Kastens und kreuzen weder Kästen noch Schrift. Zwischen verbundenen Kästen liegen mindestens 56 frei. Die Beschriftung einer Linie hat ein bis drei Wörter und steht 8 neben ihr im Freien.
Alles liegt mindestens 16 innerhalb der Fläche. Ausser beim Überblick ist sie 720 breit: viewBox="0 0 720 H", die Höhe H nach Bedarf.

Farben: Kasten #ffffff mit Rand #d2ccbd, Text #1f1d18, Nebentext und Linien #6b665a, Rahmen und Bänder #f7f5ef. Der Akzent, Fläche #e3f1e8 mit Rand #006c4b, liegt auf dem einen oder den zwei Elementen, auf die es ankommt. #b4471c nur für eine Gefahr oder Störung. Die Fläche selbst bleibt ohne Hintergrund.
Erlaubt sind g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, defs, marker, title und desc mit gewöhnlichen Attributen. Die Schriftart setzt der Code. Gemeinsame Attribute stehen einmal am <g>.
<title> nennt das Thema in höchstens acht Wörtern, <desc> sagt in ein bis zwei Sätzen, was das Diagramm aussagt. Sprache der Beschriftung ist die Sprache deiner Antworten. Quellenmarken stehen nur unter dem Block.

Aufbau, hier zwei Kästen mit einem Pfeil:
\`\`\`svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 88">
<title>Druck und Herzarbeit</title><desc>Steigt der Druck, arbeitet das Herz mehr.</desc>
<defs><marker id="p" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="#6b665a"/></marker></defs>
<g fill="none" stroke="#6b665a" stroke-width="1.5" marker-end="url(#p)"><path d="M184 44 H296"/></g>
<g fill="#ffffff" stroke="#d2ccbd"><rect x="24" y="20" width="160" height="48" rx="8"/><rect x="300" y="20" width="176" height="48" rx="8" fill="#e3f1e8" stroke="#006c4b"/></g>
<g font-size="14" fill="#1f1d18" text-anchor="middle"><text x="104" y="49">Druck steigt</text><text x="388" y="49">Herz arbeitet mehr</text></g>
<text x="240" y="36" font-size="12" fill="#6b665a" text-anchor="middle">erhöht</text>
</svg>
\`\`\`
Fertig ist es, wenn jeder Text in seinem Kasten Platz hat, jede Linie zwei Elemente verbindet und das SVG gültiges XML ist.
</zeichnen>`;
}
