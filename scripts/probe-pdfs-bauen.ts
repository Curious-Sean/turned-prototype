import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { einlesen, PDF } from "../src/server/dokumente/material";
import type { ProbeEinlesung } from "../src/server/probe-pdfs";
import { AUSZUEGE, BUCH, type Auszug } from "../src/shared/probe-pdfs";

// Ticket 492: baut die Probe-PDFs zum Brotbacken aus dem ganzen Buch. Jeder Auszug bekommt vorn eine Titelseite mit den
// Angaben, die CC BY-SA 4.0 verlangt, dahinter die Seiten des Buchs unverändert. Die Lizenzseite des Buchs kommt nicht
// mit, sie wirbt für einen anderen KI-Begleiter. Neben jedem PDF liegt eine JSON-Datei mit dem fertig eingelesenen
// Text und den Beschreibungen der Bilder: Mit Modellaufrufen dauerte das Einlesen 71 Sekunden. Die Ergebnisse liegen im Repo, das Skript läuft nur bei einer neuen
// Fassung des Buchs: npx tsx scripts/probe-pdfs-bauen.ts <buch.pdf>

const ZIEL = "src/server/probe-pdfs";
/** Buchseite 1 ist die PDF-Seite 14. */
const VERSATZ = 13;

/**
 * Beschreibungen der Seiten mit Bild, von Claude an der Seite geschrieben und geprüft, nach den Regeln in
 * bildbeschreibung.ts und in der Sprache der Seite. `nr` zählt im Auszug, die Titelseite ist 1.
 */
const BILDER: Record<string, ProbeEinlesung["bilder"]> = {
  "sauerteig-ansetzen": [
    {
      nr: 3,
      art: "beschreibung",
      text: `Figure 3.1, photo of a glass jar with a sourdough starter, headline "What a beauty!". Three labels point at the starter: "Very active fermentation", "Beautiful little bubbles", "Bubbles are equally distributed throughout the starter". A cartoon loaf says: "This is exactly the look we are trying to achieve!"

Flowchart 3.1, making a sourdough starter from scratch:
1. Mix 50 g flour + 50 g water, stir.
2. Wait 24 h.
3. Ready?
   - Yes: ready to use.
   - No: more than 10 feeds?
     - Yes: discard all, start over.
     - No: feed the mixture, then back to step 2.
Legend: "Ready" means the mixture has grown, has bubbles, and smells vinegary/yoghurty. "Feed the mixture" means discard all but 10 g, mix in 50 g flour and 50 g water.`,
    },
    {
      nr: 5,
      art: "beschreibung",
      text: `Figure 3.2, six panels showing the microbial warfare in a new starter. Small black symbols stand for different microbes, red flames appear between them from day 1 on.
1. "Microbes in the wild": ears of wheat surrounded by microbes.
2. "Spores on flour": a jar of flour surrounded by microbes.
3. "Day 1: Microbial war": a jar of starter, microbes and flames around it.
4. "Day 3: Flour fermenting microbes succeed": the same jar, microbes and flames.
5. "Day 7: Only most adapted microbes remain": the same jar, microbes and flames.
6. "Day 7+: New microbes are eliminated": the jar with two large microbes next to it, a bacterium and a fungus. Two small microbes at the bottom stand between flames.`,
    },
    {
      nr: 8,
      art: "abschrift",
      text: `Flowchart 3.2, is the starter ready to be used:
1. Create a starter.
2. Starter last fed within 3 days?
   - No: feed starter twice, 48 h before and 6 h to 12 h before. Use a 1:10:10 ratio: 10 g starter, 100 g flour, 100 g water. Then go to step 4.
   - Yes: go to step 3.
3. Feed starter 6 h to 12 h before making dough. Use a 1:5:5 ratio: 10 g starter, 50 g flour, 50 g water. Then go to step 4.
4. Bubbly? Increased in size?
   - No: back to step 3.
   - Yes: go to step 5.
5. Vinegary or yogurty smell?
   - No: back to step 3.
   - Yes: prepare dough.
A brace under steps 4 and 5 says: "Check if starter is ready to be used".`,
    },
    {
      nr: 9,
      art: "abschrift",
      text: `Flowchart 3.3, sourdough starter maintenance:
1. Make your bread dough.
2. All starter used?
   - Yes: take 10 g of your bread dough.
   - No: take all but not more than 10 g of your starter.
3. Both paths: feed using 1:5:5 ratio.
4. Bake next day?
   - Yes: make bread dough again after 8 h to 12 h.
   - No: go to step 5.
5. Baking in next 2 weeks?
   - Yes: store starter in fridge at 4 °C (40 °F), then feed again using 1:5:5 ratio 8 h to 12 h before making dough.
   - No: go to step 6.
6. Have a freezer?
   - No: dry your starter.
   - Yes: freeze your starter.
   Both paths: reactivate starter for 3 days with daily 1:5:5 feedings.`,
    },
  ],
  "brot-backen": [
    {
      nr: 4,
      art: "beschreibung",
      text: `Figure 10.1, line chart "Surface temperature". X axis: duration in minutes, 2 to 34. Y axis: temperature in °C, 20 to 100. Five curves, values read from the chart:
- Ice cube (red): rises fastest, about 50 °C at 2 min, about 71 °C at 4 min, about 91 °C at 12 min, about 99 °C at 20 min.
- Spritzing (pink): about 40 °C at 4 min, about 74 °C at 10 min, about 94 °C at 16 min, about 99 °C at 20 min.
- Preheated (black): almost the same as spritzing, about 74 °C at 10 min, flat at about 85 °C from 13 min, ends at 15 min.
- Preheated bottom (yellow): about 47 °C at 10 min, about 71 °C at 16 min, about 90 °C at 20 min, about 99 °C at 23 min.
- Non-preheated (blue): slowest, about 26 °C at 10 min, about 57 °C at 20 min, ends at about 75 °C at 26 min.`,
    },
    {
      nr: 6,
      art: "beschreibung",
      text: `Figure 10.2, schematic front view of an oven in the second stage of the bake. Labels: "Heating element" at the top and at the bottom (red lines), "Breads" (two scored loaves side by side), "Baking stone" (hatched slab on a rack under the loaves). No source of steam is drawn.`,
    },
  ],
};

const link = (adresse: string) => `<a href="${adresse}">${adresse}</a>`;

function titelseite({ titel, von, bis }: Auszug): string {
  const seiten = [String(von), String(bis)] as const;
  return `<!doctype html><meta charset="utf-8"><title>${BUCH.titel}</title><style>
    body { font: 12pt/1.5 sans-serif; margin: 0; color: #222 }
    h1 { font-size: 24pt; line-height: 1.2; margin: 30mm 0 2mm } h2 { font-size: 12pt; margin: 9mm 0 1mm } p { margin: 0 0 2mm }
    a { color: #1a5fb4 }
  </style>
  <h1>${titel.de}<br>${titel.en}</h1>
  <p>Auszug aus / Excerpt from: ${BUCH.titel}, ${BUCH.autor}</p>
  <h2>Deutsch</h2>
  <p>Auszug, Buchseiten ${seiten[0]} bis ${seiten[1]}, Titelseite ergänzt von Turned. Die Seiten des Buchs sind unverändert.</p>
  <p>Das ganze Buch: ${link(BUCH.adresse)}</p>
  <p>Lizenz: ${BUCH.lizenz}, ${link(BUCH.lizenzadresse)}. Auch dieser Auszug samt Titelseite steht unter dieser Lizenz.</p>
  <p>Der Autor hat mit Turned nichts zu tun und unterstützt Turned nicht.</p>
  <h2>English</h2>
  <p>Excerpt, book pages ${seiten[0]} to ${seiten[1]}, title page added by Turned. The pages of the book are unchanged.</p>
  <p>The whole book: ${link(BUCH.adresse)}</p>
  <p>Licence: ${BUCH.lizenz}, ${link(BUCH.lizenzadresse)}. This excerpt, including the title page, is under the same licence.</p>
  <p>The author is not affiliated with Turned and does not endorse it.</p>`;
}

const quelle = process.argv[2];
if (!quelle) throw new Error("Aufruf: npx tsx scripts/probe-pdfs-bauen.ts <buch.pdf>");
const buch = new Uint8Array(readFileSync(quelle));
mkdirSync(ZIEL, { recursive: true });
const browser = await chromium.launch();
const seite = await browser.newPage();
for (const auszug of AUSZUEGE) {
  await seite.setContent(titelseite(auszug));
  const titel = new Uint8Array(await seite.pdf({ format: "A4", margin: { top: "20mm", bottom: "20mm", left: "25mm", right: "25mm" } }));
  const pdf = await getDocument({ data: titel.slice(), verbosity: 0 }).promise;
  const daten = await pdf.extractPages([
    { document: null },
    { document: buch.slice(), includePages: [[auszug.von + VERSATZ - 1, auszug.bis + VERSATZ - 1]] },
  ]);
  await pdf.destroy();
  writeFileSync(`${ZIEL}/${auszug.id}.pdf`, daten);
  const { seiten, inhaltsverzeichnis } = await einlesen(`${auszug.id}.pdf`, daten, PDF);
  const einlesung: ProbeEinlesung = { seiten, inhaltsverzeichnis, bilder: BILDER[auszug.id] ?? [] };
  writeFileSync(`${ZIEL}/${auszug.id}.json`, `${JSON.stringify(einlesung, null, 1)}\n`);
  console.log(`${auszug.id}: ${String(daten.length)} Bytes`);
}
await browser.close();
