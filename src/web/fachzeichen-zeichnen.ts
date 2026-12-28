import { SCHALTPLAN_LAENGE_MAX, type FachzeichenArt } from "../shared/fachzeichen";
import { schaltplanZeichnen } from "./api";

// Ticket 555: zeichnet Fachzeichen. Jedes Paket lädt der Browser erst, wenn ein Block seiner Art vorkommt. Alles hier
// wirft bei fehlerhaftem Quelltext, die Oberfläche zeigt dann den Text.

/**
 * Das gezeichnete Fachzeichen. Eine Formel ist HTML von KaTeX, das jeden Text maskiert und mit `trust: false` keine
 * Adressen und keine eigenen Attribute zulässt. Alles andere ist ein SVG als Adresse eines Bilds: In einem Bild führt der
 * Browser kein Skript aus und lädt nichts von anderswo.
 */
export type Fachzeichnung = { art: "html"; html: string } | { art: "bild"; adresse: string };

/** Längster Quelltext in Zeichen. Startwerte ohne Evidenz, sie halten den Browser bei Unsinn bedienbar. */
const LAENGE_MAX: Record<FachzeichenArt, number> = { formel: 4_000, strukturformeln: 1_000, noten: 8_000, schaltplaene: SCHALTPLAN_LAENGE_MAX };

export async function fachzeichenZeichnen(art: FachzeichenArt, quelltext: string): Promise<Fachzeichnung> {
  const text = quelltext.trim();
  if (text === "" || text.length > LAENGE_MAX[art]) throw new Error("Quelltext leer oder zu lang");
  if (art === "formel") return { art: "html", html: await formel(text) };
  const svg = art === "schaltplaene" ? await schaltplan(text) : new XMLSerializer().serializeToString(await (art === "noten" ? noten(text) : strukturformel(text)));
  return { art: "bild", adresse: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
}

async function formel(text: string): Promise<string> {
  // mhchem ergänzt \ce{} für Reaktionsgleichungen.
  const [{ default: katex }] = await Promise.all([import("katex"), import("katex/contrib/mhchem"), import("katex/dist/katex.min.css")]);
  // Turny setzt die Zeichen für eine abgesetzte Formel manchmal selbst, KaTeX nimmt nur ihren Inhalt.
  const inhalt = /^\$\$([\s\S]*)\$\$$/.exec(text)?.[1] ?? /^\\\[([\s\S]*)\\\]$/.exec(text)?.[1] ?? text;
  return katex.renderToString(inhalt, { displayMode: true, throwOnError: true, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500 });
}

/** Ticket 560: Schaltpläne zeichnet der Server, der Browser lädt das Paket dafür nicht. */
async function schaltplan(text: string): Promise<string> {
  const ergebnis = await schaltplanZeichnen(text);
  if (!ergebnis.ok) throw new Error("Schaltplan nicht gezeichnet");
  return ergebnis.wert.svg;
}

async function strukturformel(text: string): Promise<SVGSVGElement> {
  // Ein Molekül, keine Reaktion und kein Satz.
  if (/[\s.>]/.test(text)) throw new Error("Kein einzelnes Molekül");
  const { default: SmilesDrawer } = await import("smiles-drawer");
  return new Promise((fertig, scheitern) => {
    SmilesDrawer.parse(
      text,
      (baum) => {
        try {
          const svg = new SmilesDrawer.SvgDrawer({ scale: 1.4 }).draw(baum, null, "light");
          const { width, height } = svg.viewBox.baseVal;
          if (!(width > 0 && height > 0)) throw new Error("Leere Strukturformel");
          fertig(svg);
        } catch (fehler) {
          scheitern(fehler instanceof Error ? fehler : new Error("Strukturformel nicht gezeichnet"));
        }
      },
      scheitern,
    );
  });
}

async function noten(text: string): Promise<SVGSVGElement> {
  if (!/^K:/m.test(text) || (text.match(/^X:/gm) ?? []).length > 1) throw new Error("Kein einzelnes Stück mit Tonart");
  const { default: abcjs } = await import("abcjs");
  const ziel = document.createElement("div");
  const [stueck] = abcjs.renderAbc(ziel, text, { staffwidth: 640 });
  const svg = ziel.querySelector("svg");
  // Eine Warnung heisst: abcjs hat ein Zeichen nicht verstanden und ausgelassen.
  if (!svg || (stueck.warnings ?? []).length > 0 || !stueck.lines.some((z) => z.staff)) throw new Error("Noten nicht gezeichnet");
  return svg;
}
